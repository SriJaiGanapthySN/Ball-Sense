# Ballsense API for Google Cloud Run. Build context: repository root.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY requirements-api.txt .
RUN pip install -r requirements-api.txt

COPY backend ./backend
COPY src ./src
COPY dataset ./dataset
COPY data ./data

# Train the series model at build time so cold starts only load it (and it always matches this scikit-learn).
RUN python -c "from src.series_predictor import load_or_train; load_or_train()"

# Cloud Run provides $PORT. One worker: multiplayer rooms and caches live in this process's memory.
CMD exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1 --proxy-headers --forwarded-allow-ips="*"
