FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim@sha256:e5b65587bce7de595f299855d7385fe7fca39b8a74baa261ba1b7147afa78e58

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY verdict_service ./verdict_service
RUN uv sync --frozen --no-dev --no-editable

# run from the built venv, uv run would resync dev dependencies at boot
ENV PATH="/app/.venv/bin:$PATH"

RUN groupadd --system --gid 10001 verdict \
    && useradd --system --uid 10001 --gid verdict --home-dir /app --shell /usr/sbin/nologin verdict \
    && mkdir -p /data /backups \
    && chown verdict:verdict /data /backups

EXPOSE 8000

# without a path both stores live in memory and a restart forgets every contributed edge
ENV VERDICT_DATABASE_PATH=/data/verdict.db \
    VERDICT_BACKUP_DIR=/backups
VOLUME ["/data", "/backups"]

USER verdict

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/v1/health', timeout=4)"]

# one worker, because sqlite and the load shedder both live in the process
CMD ["uvicorn", "verdict_service.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log", "--no-server-header"]
