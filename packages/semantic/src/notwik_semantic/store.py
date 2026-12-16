"""Vector store — sqlite-vec (dense) + SQLite FTS5 (keyword) + sqlite3 (metadata).

Dense embeddings: sqlite-vec `vec0` virtual table in metadata.db, cosine distance.
Sparse index:     SQLite FTS5 `entries_fts` virtual table, bm25() ranking.
                  Both are incremental — insert/delete touch only changed rows,
                  no full-index rebuild per write.
Hybrid search:    RRF (Reciprocal Rank Fusion) over dense + BM25 ranked lists.

Query scale: O(n·d) for dense, O(log n) for FTS5 — fast enough up to ~100k chunks.
"""

from __future__ import annotations
import hashlib
import re
import sqlite3
import threading
import time
from pathlib import Path
from typing import Sequence

import sqlite_vec


_UPSERT_CHUNK = 1000    # max rows per executemany
_RRF_K = 60             # RRF constant — standard value, controls rank-score decay
KNN_MAX = 4096          # sqlite-vec hard limit on `k` in a MATCH query
_CACHE_VERSION = 1      # bump when vectors for the same model/text change (normalization, fastembed pooling)
_CACHE_PARAMS = 900     # max hashes per IN (...) lookup, well under SQLite's variable limit
_CACHE_TOUCH_AGE = 86400  # refresh embed_cache.last_used at most once per day

Vector = bytes | Sequence[float]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _batches(seq: list, size: int = _UPSERT_CHUNK):
    """Split an IN (...) parameter list — SQLite caps bound variables at 32766."""
    for i in range(0, len(seq), size):
        yield seq[i:i + size]


def _to_blob(emb: Vector) -> bytes:
    """Ensure an embedding is packed little-endian float32 bytes for sqlite-vec."""
    if isinstance(emb, (bytes, bytearray, memoryview)):
        return bytes(emb)
    return sqlite_vec.serialize_float32(emb)


def _vec_dim(emb: Vector) -> int:
    if isinstance(emb, (bytes, bytearray, memoryview)):
        return len(emb) // 4
    return len(emb)


def _normalize_ndarray(v) -> bytes:
    """Normalize a NumPy float vector to unit length and pack as float32 bytes."""
    arr = v.astype("float32", copy=False)
    norm = float((arr * arr).sum() ** 0.5)
    if norm > 0.0:
        arr = arr / norm
    return arr.tobytes()


def _tokenize(text: str) -> list[str]:
    """Simple multilingual tokenizer: lowercase, split on non-word chars, drop empties."""
    return [t for t in re.split(r"[^\w]+", text.lower()) if t]


def _fts_match(text: str) -> str | None:
    """Build a safe FTS5 MATCH query: OR of quoted tokens (partial-match ranking)."""
    tokens = _tokenize(text)
    if not tokens:
        return None
    return " OR ".join(f'"{t}"' for t in tokens)


# ---------------------------------------------------------------------------
# VectorStore
# ---------------------------------------------------------------------------

class VectorStore:
    """
    sqlite-vec `vec0` virtual table (cosine distance) for dense ANN search,
    plus a SQLite FTS5 `entries_fts` virtual table (bm25() ranking) for
    keyword/hybrid search.

    row_id is the SQLite AUTOINCREMENT PK — links all three tables together
    (vec_entries.rowid == entries_fts.rowid == entries.row_id).
    dist values returned are normalized to [0, 1] across all search modes:
      0.0 = perfect match, 1.0 = worst match in the result set.
    """

    def __init__(self, data_dir: Path, model_name: str) -> None:
        self._data_dir = data_dir
        self._model_name = model_name
        self._model = None
        self._db: sqlite3.Connection | None = None
        self._lock = threading.RLock()
        # Embedding cache lives in its own file so a reindex keeps it; own lock so encoding never blocks searches.
        self._cache_db: sqlite3.Connection | None = None
        self._cache_lock = threading.Lock()
        self._cache_model = f"{model_name}|v{_CACHE_VERSION}"
        self._vec_ready = False

    # ------------------------------------------------------------------
    # Lazy init
    # ------------------------------------------------------------------

    @property
    def model(self):
        if self._model is None:
            import warnings
            from fastembed import TextEmbedding
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                self._model = TextEmbedding(self._model_name)
        return self._model

    @property
    def db(self) -> sqlite3.Connection:
        if self._db is None:
            conn = sqlite3.connect(
                str(self._data_dir / "metadata.db"),
                check_same_thread=False,
            )
            conn.row_factory = sqlite3.Row
            conn.enable_load_extension(True)
            sqlite_vec.load(conn)
            conn.enable_load_extension(False)
            conn.executescript("""
                PRAGMA journal_mode=WAL;
                PRAGMA synchronous=NORMAL;
                PRAGMA busy_timeout=5000;
                PRAGMA temp_store=MEMORY;
                CREATE TABLE IF NOT EXISTS entries (
                    row_id        INTEGER PRIMARY KEY AUTOINCREMENT,
                    str_id        TEXT UNIQUE NOT NULL,
                    document      TEXT NOT NULL DEFAULT '',
                    title         TEXT NOT NULL DEFAULT '',
                    tags          TEXT NOT NULL DEFAULT '',
                    category      TEXT NOT NULL DEFAULT '',
                    path          TEXT NOT NULL DEFAULT '',
                    mtime         TEXT NOT NULL DEFAULT '',
                    file_id       TEXT NOT NULL DEFAULT '',
                    chunk_heading TEXT NOT NULL DEFAULT '',
                    chunk_idx     INTEGER NOT NULL DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS idx_path     ON entries(path);
                CREATE INDEX IF NOT EXISTS idx_file_id  ON entries(file_id);
                CREATE INDEX IF NOT EXISTS idx_category ON entries(category);
                CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(document, title);
            """)
            conn.commit()
            self._db = conn
        return self._db

    def _vec_table_exists(self) -> bool:
        if self._vec_ready:
            return True
        exists = self.db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='vec_entries'"
        ).fetchone() is not None
        if exists:
            self._vec_ready = True
        return exists

    def _ensure_vec_table(self, dim: int) -> None:
        """Create the vec0 virtual table on first write. Must be called under _lock."""
        if self._vec_ready:
            return
        self.db.execute(
            f"CREATE VIRTUAL TABLE IF NOT EXISTS vec_entries "
            f"USING vec0(embedding float[{dim}] distance_metric=cosine)"
        )
        self._vec_ready = True

    def _vec_insert(self, row_ids: list[int], embeddings: Sequence[Vector]) -> None:
        """Insert new rows into the vec0 table. Caller commits under _lock."""
        if not row_ids:
            return
        self._ensure_vec_table(_vec_dim(embeddings[0]))
        for i in range(0, len(row_ids), _UPSERT_CHUNK):
            sl = slice(i, i + _UPSERT_CHUNK)
            self.db.executemany(
                "INSERT INTO vec_entries(rowid, embedding) VALUES (?, ?)",
                [(rid, _to_blob(emb)) for rid, emb in zip(row_ids[sl], embeddings[sl])],
            )

    def _vec_delete(self, row_ids: list[int]) -> None:
        """Delete rows from the vec0 table by rowid. Caller commits under _lock."""
        if not row_ids or not self._vec_table_exists():
            return
        for part in _batches(row_ids):
            ph = ",".join("?" * len(part))
            self.db.execute(f"DELETE FROM vec_entries WHERE rowid IN ({ph})", part)

    # ------------------------------------------------------------------
    # FTS5 keyword index management
    # ------------------------------------------------------------------

    def _fts_insert(self, row_ids: list[int], documents: list[str], metadatas: list[dict]) -> None:
        """Insert new rows into the FTS5 table. Caller commits under _lock."""
        if not row_ids:
            return
        for i in range(0, len(row_ids), _UPSERT_CHUNK):
            sl = slice(i, i + _UPSERT_CHUNK)
            self.db.executemany(
                "INSERT INTO entries_fts(rowid, document, title) VALUES (?, ?, ?)",
                [(rid, doc, meta.get("title", ""))
                 for rid, doc, meta in zip(row_ids[sl], documents[sl], metadatas[sl])],
            )

    def _fts_delete(self, row_ids: list[int]) -> None:
        """Delete rows from the FTS5 table by rowid. Caller commits under _lock."""
        if not row_ids:
            return
        for part in _batches(row_ids):
            ph = ",".join("?" * len(part))
            self.db.execute(f"DELETE FROM entries_fts WHERE rowid IN ({ph})", part)

    # ------------------------------------------------------------------
    # Encoding (normalized float32 blobs)
    # ------------------------------------------------------------------

    def encode(self, text: str) -> Vector:
        return _normalize_ndarray(next(iter(self.model.embed([text]))))

    def encode_batch(self, texts: list[str]) -> list[Vector]:
        if not texts:
            return []
        return [_normalize_ndarray(v) for v in self.model.embed(texts)]

    # ------------------------------------------------------------------
    # Embedding cache — (model|version, sha256(text)) → float32 blob
    # ------------------------------------------------------------------

    @property
    def cache_db(self) -> sqlite3.Connection:
        if self._cache_db is None:
            conn = sqlite3.connect(
                str(self._data_dir / "embed_cache.db"),
                check_same_thread=False,
            )
            conn.executescript("""
                PRAGMA journal_mode=WAL;
                PRAGMA synchronous=NORMAL;
                PRAGMA busy_timeout=5000;
                CREATE TABLE IF NOT EXISTS embed_cache (
                    id        INTEGER PRIMARY KEY,
                    model     TEXT    NOT NULL,
                    text_hash BLOB    NOT NULL,
                    embedding BLOB    NOT NULL,
                    last_used INTEGER NOT NULL,
                    UNIQUE (model, text_hash)
                );
            """)
            conn.commit()
            self._cache_db = conn
        return self._cache_db

    @staticmethod
    def _text_hash(text: str) -> bytes:
        return hashlib.sha256(text.encode("utf-8")).digest()

    def cache_get(self, texts: list[str]) -> list[bytes | None]:
        """Cached float32 blob per text (None on miss); touches last_used at most once per day."""
        hashes = [self._text_hash(t) for t in texts]
        found: dict[bytes, bytes] = {}
        stale_touch: list[bytes] = []
        unique = list(dict.fromkeys(hashes))
        now = int(time.time())
        touch_before = now - _CACHE_TOUCH_AGE
        with self._cache_lock:
            db = self.cache_db
            for i in range(0, len(unique), _CACHE_PARAMS):
                part = unique[i:i + _CACHE_PARAMS]
                ph = ",".join("?" * len(part))
                for h, blob, last_used in db.execute(
                    f"SELECT text_hash, embedding, last_used FROM embed_cache "
                    f"WHERE model = ? AND text_hash IN ({ph})",
                    [self._cache_model, *part],
                ):
                    found[h] = bytes(blob)
                    if last_used < touch_before:
                        stale_touch.append(h)
            if stale_touch:
                for i in range(0, len(stale_touch), _CACHE_PARAMS):
                    part = stale_touch[i:i + _CACHE_PARAMS]
                    ph = ",".join("?" * len(part))
                    db.execute(
                        f"UPDATE embed_cache SET last_used = ? "
                        f"WHERE model = ? AND text_hash IN ({ph})",
                        [now, self._cache_model, *part],
                    )
                db.commit()
        return [found.get(h) for h in hashes]

    def cache_put(self, texts: list[str], embeddings: Sequence[Vector]) -> None:
        if not texts:
            return
        now = int(time.time())
        rows = [
            (self._cache_model, self._text_hash(t), _to_blob(e), now)
            for t, e in zip(texts, embeddings)
        ]
        with self._cache_lock:
            self.cache_db.executemany(
                "INSERT OR REPLACE INTO embed_cache(model, text_hash, embedding, last_used) "
                "VALUES (?, ?, ?, ?)",
                rows,
            )
            self.cache_db.commit()

    def cache_prune(self, max_age_days: int) -> int:
        """Delete entries (any model) not used for max_age_days. Returns rows removed."""
        cutoff = int(time.time()) - max_age_days * 86400
        with self._cache_lock:
            n = self.cache_db.execute(
                "DELETE FROM embed_cache WHERE last_used < ?", (cutoff,)
            ).rowcount
            self.cache_db.commit()
        return n

    def encode_cached(self, texts: list[str]) -> list[Vector]:
        """Like encode_batch, but only texts missing from the cache are encoded."""
        vectors: list[Vector | None] = self.cache_get(texts)
        missing = list(dict.fromkeys(t for t, v in zip(texts, vectors) if v is None))
        if missing:
            fresh_list = self.encode_batch(missing)
            self.cache_put(missing, fresh_list)
            fresh = dict(zip(missing, fresh_list))
            return [v if v is not None else fresh[t] for t, v in zip(texts, vectors)]
        return vectors  # type: ignore[return-value]

    # ------------------------------------------------------------------
    # Metadata & write helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _row_to_meta(row: sqlite3.Row) -> dict:
        return {
            "title":         row["title"],
            "tags":          row["tags"],
            "category":      row["category"],
            "path":          row["path"],
            "mtime":         row["mtime"],
            "file_id":       row["file_id"],
            "chunk_heading": row["chunk_heading"],
            "chunk_idx":     row["chunk_idx"],
        }

    def _delete_file_ids_locked(self, file_ids: list[str]) -> int:
        """Delete all chunks of the given file_ids across all tables. Caller commits under _lock."""
        if not file_ids:
            return 0
        row_ids: list[int] = []
        removed_files: set[str] = set()
        for part in _batches(file_ids):
            ph = ",".join("?" * len(part))
            rows = self.db.execute(
                f"SELECT row_id, file_id FROM entries WHERE file_id IN ({ph})", part
            ).fetchall()
            for r in rows:
                row_ids.append(r["row_id"])
                removed_files.add(r["file_id"])
            if rows:
                self.db.execute(f"DELETE FROM entries WHERE file_id IN ({ph})", part)
        if row_ids:
            self._vec_delete(row_ids)
            self._fts_delete(row_ids)
        return len(removed_files)

    def _insert_entries(self, ids: list[str], documents: list[str], metadatas: list[dict]) -> list[int]:
        """Insert entries into SQLite; return their new row_ids in order. Caller commits under _lock."""
        for i in range(0, len(ids), _UPSERT_CHUNK):
            sl = slice(i, i + _UPSERT_CHUNK)
            self.db.executemany(
                """INSERT INTO entries
                   (str_id, document, title, tags, category, path,
                    mtime, file_id, chunk_heading, chunk_idx)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                [
                    (id_, doc,
                     meta.get("title", ""),         meta.get("tags", ""),
                     meta.get("category", ""),       meta.get("path", ""),
                     meta.get("mtime", ""),          meta.get("file_id", ""),
                     meta.get("chunk_heading", ""),  meta.get("chunk_idx", 0))
                    for id_, doc, meta in zip(ids[sl], documents[sl], metadatas[sl])
                ],
            )
        mapping: dict[str, int] = {}
        for part in _batches(ids):
            ph = ",".join("?" * len(part))
            rows = self.db.execute(
                f"SELECT str_id, row_id FROM entries WHERE str_id IN ({ph})", part
            ).fetchall()
            mapping.update((r["str_id"], r["row_id"]) for r in rows)
        return [mapping[id_] for id_ in ids]

    def _fetch_rows_by_id(self, rids: list[int]) -> dict[int, sqlite3.Row]:
        row_map: dict[int, sqlite3.Row] = {}
        for part in _batches(rids):
            ph = ",".join("?" * len(part))
            for r in self.db.execute(f"SELECT * FROM entries WHERE row_id IN ({ph})", part):
                row_map[r["row_id"]] = r
        return row_map

    # ------------------------------------------------------------------
    # Write API
    # ------------------------------------------------------------------

    def replace_files(
        self,
        file_ids: list[str],
        ids: list[str],
        embeddings: Sequence[Vector],
        documents: list[str],
        metadatas: list[dict],
    ) -> None:
        """Atomically remove all existing chunks for `file_ids` and insert the replacement chunks in one transaction."""
        if not file_ids and not ids:
            return
        with self._lock:
            if embeddings:
                self._ensure_vec_table(_vec_dim(embeddings[0]))
            try:
                self._delete_file_ids_locked(file_ids)
                if ids:
                    new_row_ids = self._insert_entries(ids, documents, metadatas)
                    self._vec_insert(new_row_ids, embeddings)
                    self._fts_insert(new_row_ids, documents, metadatas)
                self.db.commit()
            except Exception:
                self.db.rollback()
                raise

    def delete_by_file_ids(self, file_ids: list[str]) -> int:
        """Delete all chunks belonging to any of `file_ids` in one transaction. Returns number of files removed."""
        if not file_ids:
            return 0
        with self._lock:
            try:
                removed = self._delete_file_ids_locked(file_ids)
                self.db.commit()
                return removed
            except Exception:
                self.db.rollback()
                raise

    # ------------------------------------------------------------------
    # Read API
    # ------------------------------------------------------------------

    def count(self) -> int:
        """Number of indexed chunks (long notes are split into several)."""
        with self._lock:
            return self.db.execute("SELECT COUNT(*) FROM entries").fetchone()[0]

    def count_files(self) -> int:
        """Number of distinct source files (notes), regardless of chunking."""
        with self._lock:
            return self.db.execute("SELECT COUNT(DISTINCT file_id) FROM entries").fetchone()[0]

    def get_file_stamps(self) -> dict[str, str]:
        """Map file_id -> mtime without loading document bodies."""
        with self._lock:
            rows = self.db.execute("SELECT DISTINCT file_id, mtime FROM entries").fetchall()
            return {r["file_id"]: r["mtime"] for r in rows}

    def query(self, embedding: Vector, n: int) -> list[tuple]:
        """Dense search. Returns (document, metadata, dist) where dist ∈ [0, 1]."""
        with self._lock:
            if not self._vec_table_exists():
                return []

            q = _to_blob(embedding)
            matches = self.db.execute(
                "SELECT rowid, distance FROM vec_entries WHERE embedding MATCH ? AND k = ? "
                "ORDER BY distance",
                (q, min(n, KNN_MAX)),
            ).fetchall()
            if not matches:
                return []

            row_map = self._fetch_rows_by_id([row_id for row_id, _ in matches])
            results = []
            for row_id, distance in matches:
                row = row_map.get(row_id)
                if row is None:
                    continue
                dist = float(distance) / 2.0   # cosine distance ∈ [0, 2] → normalize to [0, 1]
                results.append((row["document"], self._row_to_meta(row), dist))
            return results

    def bm25_query(self, text: str, n: int) -> list[tuple]:
        """Keyword search via SQLite FTS5 bm25(). Returns (document, metadata, dist) where dist ∈ [0, 1]."""
        with self._lock:
            match = _fts_match(text)
            if match is None:
                return []

            rows = self.db.execute(
                "SELECT entries.*, bm25(entries_fts) AS score FROM entries_fts "
                "JOIN entries ON entries.row_id = entries_fts.rowid "
                "WHERE entries_fts MATCH ? ORDER BY bm25(entries_fts) LIMIT ?",
                (match, n),
            ).fetchall()
            if not rows:
                return []

            best = -rows[0]["score"]   # most negative row = best match
            if best <= 0.0:
                return []

            return [
                (row["document"], self._row_to_meta(row), 1.0 - (-row["score"]) / best)
                for row in rows
            ]

    def hybrid_query(self, embedding: Vector, text: str, n: int) -> list[tuple]:
        """Hybrid search: RRF fusion of dense + BM25 rankings. Returns (document, metadata, dist) in [0, 1]."""
        with self._lock:
            total = self.count()
            if not total:
                return []

            n_fetch = min(n * 4, total, KNN_MAX)

            dense_ranked: list[int] = []
            if self._vec_table_exists():
                q = _to_blob(embedding)
                matches = self.db.execute(
                    "SELECT rowid FROM vec_entries WHERE embedding MATCH ? AND k = ? "
                    "ORDER BY distance",
                    (q, n_fetch),
                ).fetchall()
                dense_ranked = [r[0] for r in matches]

            bm25_ranked: list[int] = []
            match = _fts_match(text)
            if match is not None:
                rows = self.db.execute(
                    "SELECT rowid FROM entries_fts WHERE entries_fts MATCH ? "
                    "ORDER BY bm25(entries_fts) LIMIT ?",
                    (match, n_fetch),
                ).fetchall()
                bm25_ranked = [r[0] for r in rows]

            scores: dict[int, float] = {}
            for rank, rid in enumerate(dense_ranked):
                scores[rid] = scores.get(rid, 0.0) + 1.0 / (_RRF_K + rank + 1)
            for rank, rid in enumerate(bm25_ranked):
                scores[rid] = scores.get(rid, 0.0) + 1.0 / (_RRF_K + rank + 1)

            if not scores:
                return []

            sorted_rids = sorted(scores, key=scores.__getitem__, reverse=True)[:n]
            max_score = scores[sorted_rids[0]] or 1.0
            row_map = self._fetch_rows_by_id(sorted_rids)

            results = []
            for rid in sorted_rids:
                row = row_map.get(rid)
                if row is None:
                    continue
                dist = 1.0 - scores[rid] / max_score
                results.append((row["document"], self._row_to_meta(row), dist))
            return results
