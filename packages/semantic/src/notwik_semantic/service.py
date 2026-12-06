"""The operations of the sidecar (spec T88), independent of HTTP: sync, upsert, remove, search over a VectorStore."""
from __future__ import annotations

from .store import VectorStore

MAX_K = 50
_SNIPPET = 200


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
        return {m["file_id"]: m["mtime"] for m in self.store.get_all_metadata()}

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
        total = 0
        for note in notes:
            path = self._path(note)
            chunks = note.get("chunks") or []
            title = str(note.get("title", ""))
            self._remove_path(path)
            if not chunks:
                continue
            heads = [str(c.get("heading", "")) for c in chunks]
            texts = [str(c.get("text", "")) for c in chunks]
            vectors = self.store.encode_cached([f"{title}\n{h}\n{t}".strip() for h, t in zip(heads, texts)])
            meta = {
                "file_id": path, "path": path, "title": title, "tags": ",".join(str(t) for t in note.get("tags", [])),
                "category": _folder(path), "mtime": str(note.get("stamp", "")),
            }
            self.store.upsert_batch(
                [_chunk_id(path, i) for i in range(len(chunks))], vectors, texts,
                [{**meta, "chunk_heading": h, "chunk_idx": i} for i, h in enumerate(heads)],
            )
            total += len(chunks)
        return {"upserted": len(notes), "chunks": total}

    def remove(self, paths: list[str]) -> dict:
        removed = sum(self._remove_path(p) for p in paths)
        return {"removed": removed}

    def _remove_path(self, path: str) -> int:
        ids = self.store.get_by_file_id(path)
        for i in ids:
            self.store.delete(i)
        return 1 if ids else 0

    @staticmethod
    def _path(note: dict) -> str:
        path = note.get("path")
        if not isinstance(path, str) or not path or path.startswith("/") or ".." in path.split("/"):
            raise BadRequest("every note needs a DocRoot-relative 'path'")
        return path

    # -- search --------------------------------------------------------

    def search(self, query: str, k: int = 10, mode: str = "hybrid", tags: list[str] | None = None, folder: str | None = None) -> list[dict]:
        if not isinstance(query, str) or not query.strip():
            raise BadRequest("'query' must be a non-empty string")
        if mode not in ("hybrid", "dense", "keyword"):
            raise BadRequest("'mode' must be hybrid, dense or keyword")
        k = max(1, min(int(k), MAX_K))
        # Hits are merged per note, so a few notes with many chunks must not use up the whole pool: take far more chunks than k.
        fetch = min(max(k * 20, 200), 500)
        if mode == "keyword":
            rows = self.store.bm25_query(query, fetch, None)
        elif mode == "dense":
            rows = self.store.query(self.store.encode(query), fetch, None)
        else:
            rows = self.store.hybrid_query(self.store.encode(query), query, fetch, None)
        wanted = {t.lower() for t in tags or []}
        prefix = (folder.strip("/") + "/") if folder else ""
        hits: dict[str, dict] = {}
        for document, meta, dist in rows:
            note_tags = [t for t in meta["tags"].split(",") if t]
            if wanted and not wanted & {t.lower() for t in note_tags}:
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
