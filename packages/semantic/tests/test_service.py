import hashlib
import math

import pytest
from starlette.testclient import TestClient

from notwik_semantic.app import create_app
from notwik_semantic.service import BadRequest, Service
from notwik_semantic.store import VectorStore


class FakeStore(VectorStore):
    """Bag-of-words embeddings from hashed words: no model download, similar words → similar vectors."""

    def encode_batch(self, texts):
        out = []
        for text in texts:
            v = [0.0] * 64
            for word in text.lower().split():
                v[int(hashlib.md5(word.encode()).hexdigest(), 16) % 64] += 1.0
            norm = math.sqrt(sum(x * x for x in v)) or 1.0
            out.append([x / norm for x in v])
        return out

    def encode(self, text):
        return self.encode_batch([text])[0]


def note(path, title, text, tags=(), stamp="1:1", heading=""):
    return {"path": path, "stamp": stamp, "title": title, "tags": list(tags), "chunks": [{"heading": heading, "text": text}]}


@pytest.fixture
def service(tmp_path):
    return Service(FakeStore(tmp_path, "fake"))


def test_upsert_and_search_modes(service):
    service.upsert([
        note("a/Cheese.html", "Cheese", "gouda and cheddar are cheese", ["food"]),
        note("b/Cars.html", "Cars", "engine wheels and brakes", ["tech"]),
    ])
    for mode in ("hybrid", "dense", "keyword"):
        hits = service.search("cheddar cheese", mode=mode)
        assert hits[0]["path"] == "a/Cheese.html", mode
        assert 0 <= hits[0]["score"] <= 1
    assert service.stats() == {"notes": 2, "chunks": 2}


def test_filters_by_tags_or_and_diacritics_and_folder(service):
    service.upsert([
        note("a/One.html", "One", "shared words here", ["dům", "jaro"]),
        note("b/Two.html", "Two", "shared words here", ["dům"]),
    ])
    assert sorted(h["path"] for h in service.search("shared words", tags=["DUM", "jaro"])) == ["a/One.html", "b/Two.html"]
    assert [h["path"] for h in service.search("shared words", tags=["dum", "JARO"], tag_mode="and")] == ["a/One.html"]
    assert [h["path"] for h in service.search("shared words", folder="a")] == ["a/One.html"]
    assert len(service.search("shared words", k=100)) == 2
    with pytest.raises(BadRequest):
        service.search("shared words", tag_mode="xor")


def test_upsert_replaces_chunks_and_empty_note_is_removed(service):
    service.upsert([{"path": "n.html", "stamp": "1:1", "title": "N", "tags": [], "chunks": [{"heading": "h", "text": "alpha"}, {"heading": "i", "text": "beta"}]}])
    assert service.stats()["chunks"] == 2
    service.upsert([note("n.html", "N", "gamma", stamp="2:2")])
    assert service.stats() == {"notes": 1, "chunks": 1}
    service.upsert([{"path": "n.html", "stamp": "3:3", "title": "N", "tags": [], "chunks": []}])
    assert service.stats() == {"notes": 0, "chunks": 0}


def test_search_returns_one_hit_per_note(service):
    service.upsert([{"path": "n.html", "stamp": "1:1", "title": "N", "tags": [], "chunks": [{"heading": "a", "text": "apple pie"}, {"heading": "b", "text": "apple tart"}]}])
    assert len(service.search("apple")) == 1


def test_search_fills_k_when_a_few_notes_own_most_chunks(service):
    # Two notes with many matching chunks must not crowd the other notes out of the top k.
    many = [{"heading": str(i), "text": f"poe meter measurement part{i}"} for i in range(40)]
    service.upsert([
        {"path": "big1.html", "stamp": "1:1", "title": "B1", "tags": [], "chunks": many},
        {"path": "big2.html", "stamp": "1:1", "title": "B2", "tags": [], "chunks": many},
        note("c.html", "C", "poe power"),
        note("d.html", "D", "meter reading"),
        note("e.html", "E", "measurement notes"),
    ])
    assert len(service.search("poe meter measurement", k=5)) == 5


def test_sync_reports_stale_and_removes_missing(service):
    service.upsert([note("keep.html", "K", "x one", stamp="1:1"), note("old.html", "O", "y two", stamp="1:1"), note("changed.html", "C", "z three", stamp="1:1")])
    result = service.sync([{"path": "keep.html", "stamp": "1:1"}, {"path": "changed.html", "stamp": "9:9"}, {"path": "new.html", "stamp": "1:1"}])
    assert sorted(result["stale"]) == ["changed.html", "new.html"]
    assert result["removed"] == 1
    assert service.stats()["notes"] == 2


def test_remove_and_bad_requests(service):
    service.upsert([note("a.html", "A", "text")])
    assert service.remove(["a.html", "missing.html"]) == {"removed": 1}
    with pytest.raises(BadRequest):
        service.upsert([{"title": "no path"}])
    with pytest.raises(BadRequest):
        service.upsert([note("../x.html", "X", "t")])
    with pytest.raises(BadRequest):
        service.search("  ")
    with pytest.raises(BadRequest):
        service.search("x", mode="nonsense")


def test_http_auth_health_and_roundtrip(service):
    ready = {"value": False}
    client = TestClient(create_app(service, "secret", "fake", lambda: ready["value"]))
    auth = {"Authorization": "Bearer secret"}
    health = client.get("/health").json()
    assert health["ok"] and health["ready"] is False and health["model"] == "fake"
    assert client.post("/v1/search", json={"query": "x"}).status_code == 401
    assert client.post("/v1/search", json={"query": "x"}, headers={"Authorization": "Bearer nope"}).status_code == 401
    # Not ready: model operations answer 503, the others work.
    assert client.post("/v1/upsert", json={"notes": []}, headers=auth).status_code == 503
    assert client.post("/v1/sync", json={"notes": []}, headers=auth).json() == {"stale": [], "removed": 0}
    ready["value"] = True
    assert client.post("/v1/upsert", json={"notes": [note("a.html", "Apple", "apple pie")]}, headers=auth).json() == {"upserted": 1, "chunks": 1}
    hits = client.post("/v1/search", json={"query": "apple", "k": 3}, headers=auth).json()["hits"]
    assert [h["path"] for h in hits] == ["a.html"]
    assert client.post("/v1/remove", json={"paths": ["a.html"]}, headers=auth).json() == {"removed": 1}
    assert client.post("/v1/search", json={"query": ""}, headers=auth).status_code == 400
    assert client.post("/v1/upsert", content=b"not json", headers=auth).status_code == 400


def test_http_cors_preflight_for_the_app_origin(service):
    client = TestClient(create_app(service, "secret", "fake"))
    r = client.options("/v1/search", headers={"Origin": "tauri://localhost", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"})
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "tauri://localhost"
    assert client.options("/v1/search", headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "POST"}).headers.get("access-control-allow-origin") is None
