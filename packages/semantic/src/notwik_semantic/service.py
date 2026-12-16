"""The operations of the sidecar (spec T88), independent of HTTP: sync, upsert, remove, search over a VectorStore."""
from __future__ import annotations

import unicodedata

from .store import KNN_MAX, VectorStore

MAX_K = 100
_SNIPPET = 200


def _fold(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()


class BadRequest(ValueError):
    """The request is malformed; the HTTP layer answers 400."""


def _chunk_id(path: str, idx: int) -> str:
    return f"{path}#{idx}"


def _folder(path: str) -> str:
    return path.rsplit("/", 1)[0] if "/" in path else "root"


class Service:
    def __init__(self, store: VectorStore) -> None:
        self.store = store

    # -- state ---------------------------------------------------------

    def stats(self) -> dict:
        return {"notes": self.store.count_files(), "chunks": self.store.count()}

    def _stamps(self) -> dict[str, str]:
        return self.store.get_file_stamps()

    # -- writes --------------------------------------------------------

    def sync(self, notes: list[dict]) -> dict:
        """Which of the given notes must be uploaded again; notes not listed are removed."""
        known = self._stamps()
        wanted = {}
        for n in notes:
            wanted[self._path(n)] = str(n.get("stamp", ""))
        stale = [p for p, stamp in wanted.items() if known.get(p) != stamp]
        gone = [p for p in known if p not in wanted]
        self.remove(gone)
        return {"stale": stale, "removed": len(gone)}

    def upsert(self, notes: list[dict]) -> dict:
        # Validate every note first; if the same path appears twice in one batch, the last one wins.
        by_path: dict[str, dict] = {}
        for note in notes:
            by_path[self._path(note)] = note
        if not by_path:
            return {"upserted": 0, "chunks": 0}

        ids: list[str] = []
        texts: list[str] = []
        embed_inputs: list[str] = []
        metadatas: list[dict] = []
        for path, note in by_path.items():
            chunks = note.get("chunks") or []
            if not chunks:
                continue
            title = str(note.get("title", ""))
            base_meta = {
                "file_id": path, "path": path, "title": title, "tags": ",".join(str(t) for t in note.get("tags", [])),
                "category": _folder(path), "mtime": str(note.get("stamp", "")),
            }
            for i, c in enumerate(chunks):
                h = str(c.get("heading", ""))
                t = str(c.get("text", ""))
                ids.append(_chunk_id(path, i))
                texts.append(t)
                embed_inputs.append(f"{title}\n{h}\n{t}".strip())
                metadatas.append({**base_meta, "chunk_heading": h, "chunk_idx": i})

        vectors = self.store.encode_cached(embed_inputs) if embed_inputs else []
        self.store.replace_files(list(by_path.keys()), ids, vectors, texts, metadatas)
        return {"upserted": len(notes), "chunks": len(ids)}

    def remove(self, paths: list[str]) -> dict:
        return {"removed": self.store.delete_by_file_ids(paths)}

    @staticmethod
    def _path(note: dict) -> str:
        path = note.get("path")
        if not isinstance(path, str) or not path or path.startswith("/") or ".." in path.split("/"):
            raise BadRequest("every note needs a DocRoot-relative 'path'")
        return path

    # -- search --------------------------------------------------------

    def search(
        self, query: str, k: int = 10, mode: str = "hybrid", tags: list[str] | None = None, folder: str | None = None, tag_mode: str = "or",
    ) -> list[dict]:
        if not isinstance(query, str) or not query.strip():
            raise BadRequest("'query' must be a non-empty string")
        if mode not in ("hybrid", "dense", "keyword"):
            raise BadRequest("'mode' must be hybrid, dense or keyword")
        if tag_mode not in ("or", "and"):
            raise BadRequest("'tag_mode' must be or or and")
        k = max(1, min(int(k), MAX_K))
        total = self.store.count()
        if total == 0:
            return []
        # Hits are merged per note, and tag/folder filters run in Python, so fetch up to KNN_MAX when filtering.
        fetch = min(total, KNN_MAX) if (tags or folder) else min(max(k * 20, 200), total, KNN_MAX)
        if mode == "keyword":
            rows = self.store.bm25_query(query, fetch, None)
        elif mode == "dense":
            rows = self.store.query(self.store.encode(query), fetch, None)
        else:
            rows = self.store.hybrid_query(self.store.encode(query), query, fetch, None)
        wanted = {_fold(str(t)) for t in (tags or []) if str(t).strip()}
        prefix = (folder.strip("/") + "/") if folder else ""
        hits: dict[str, dict] = {}
        for document, meta, dist in rows:
            note_tags = [t for t in meta["tags"].split(",") if t]
            if wanted:
                folded = {_fold(t) for t in note_tags}
                if (not (wanted <= folded)) if tag_mode == "and" else (not (wanted & folded)):
                    continue
            if prefix and not meta["path"].startswith(prefix):
                continue
            if meta["path"] in hits:
                continue
            hits[meta["path"]] = {
                "path": meta["path"], "title": meta["title"], "tags": note_tags, "heading": meta["chunk_heading"],
                "snippet": document[:_SNIPPET], "score": round(1.0 - dist, 4),
            }
        return sorted(hits.values(), key=lambda h: -h["score"])[:k]
