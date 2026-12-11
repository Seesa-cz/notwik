# notwik-semantic sidecar for the web version (T126). Build context: the repository root.
FROM python:3.13-slim
ENV PIP_NO_CACHE_DIR=1 PYTHONUNBUFFERED=1 FASTEMBED_CACHE_PATH=/opt/models
COPY packages/semantic /src/semantic
RUN pip install /src/semantic && rm -rf /src/semantic
# The model is part of the image, so the container starts without internet access; the hub cache writes some files 0600.
RUN notwik-semantic download && chmod -R a+rX /opt/models
# Same uid as the web container's user (node, 1000): it reads the token file, which the service writes for its owner only.
RUN useradd --uid 1000 --create-home semantic && mkdir -p /data/semantic && chown semantic /data/semantic
USER semantic
EXPOSE 7731
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD python -c "import urllib.request,sys; urllib.request.urlopen('http://127.0.0.1:7731/health', timeout=3)" || exit 1
CMD ["notwik-semantic", "serve", "--data", "/data/semantic", "--host", "0.0.0.0"]
