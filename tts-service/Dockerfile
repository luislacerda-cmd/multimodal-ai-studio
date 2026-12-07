FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/models \
    AUDIO_CACHE_DIR=/audio_cache \
    PORT=5000

WORKDIR /app

# torch somente CPU: imagem ~5x menor que a versão com CUDA
RUN pip install torch --index-url https://download.pytorch.org/whl/cpu
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app.py .

EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:5000/health')"

# 1 worker (os modelos ficam em memória uma só vez) + threads para /health responder
# durante sínteses longas; timeout alto porque o Bark em CPU é lento.
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "1", "--threads", "4", "--timeout", "900", "app:app"]
