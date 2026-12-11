"""Command line: `notwik-semantic serve --data <dir> [--port 7731] [--host 127.0.0.1] [--model <fastembed model>]`,
`notwik-semantic download [--model <fastembed model>]` (fetches the model ahead, used by the install script)."""
from __future__ import annotations

import argparse
import os
import secrets
import threading
from pathlib import Path

DEFAULT_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
DEFAULT_PORT = 7731


def read_token(data: Path) -> str:
    """The token lives in <data>/token, created on first start; the client reads it from the same file or a setting."""
    data.mkdir(parents=True, exist_ok=True)
    path = data / "token"
    if not path.exists():
        path.write_text(secrets.token_urlsafe(24), encoding="utf-8")
        try:
            path.chmod(0o600)
        except OSError:
            pass  # Windows
    return path.read_text(encoding="utf-8").strip()


def main() -> None:
    parser = argparse.ArgumentParser(prog="notwik-semantic")
    sub = parser.add_subparsers(dest="command", required=True)
    serve = sub.add_parser("serve", help="run the HTTP service on 127.0.0.1")
    serve.add_argument("--data", required=True, type=Path, help="index folder, outside the DocRoot")
    serve.add_argument("--port", type=int, default=DEFAULT_PORT)
    serve.add_argument("--host", default="127.0.0.1", help="address to listen on; 0.0.0.0 only inside a container network (web version)")
    serve.add_argument("--model", default=DEFAULT_MODEL)
    download = sub.add_parser("download", help="fetch the embedding model into the cache and exit")
    download.add_argument("--model", default=DEFAULT_MODEL)
    args = parser.parse_args()

    # fastembed's default cache is in the temp folder; keep the model between runs.
    os.environ.setdefault("FASTEMBED_CACHE_PATH", str(Path.home() / '.cache' / 'fastembed'))
    if args.command == "download":
        from fastembed import TextEmbedding
        TextEmbedding(args.model)
        print(f"model {args.model} in {os.environ['FASTEMBED_CACHE_PATH']}", flush=True)
        return
    import uvicorn
    from .app import create_app, warm_up
    from .service import Service
    from .store import VectorStore

    args.data.mkdir(parents=True, exist_ok=True)
    token = read_token(args.data)
    service = Service(VectorStore(args.data, args.model))
    ready = threading.Event()
    threading.Thread(target=warm_up, args=(service, ready), daemon=True).start()
    print(f"notwik-semantic on http://{args.host}:{args.port}  token file: {args.data / 'token'}", flush=True)
    uvicorn.run(create_app(service, token, args.model, ready.is_set), host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
