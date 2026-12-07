"""
Serviço de síntese de fala (Text-to-Speech) do Multimodal AI Studio.

Dois motores, ambos modelos públicos do Hugging Face executados localmente em CPU:
  - "bark": suno/bark-small  -> voz expressiva e natural, porém lenta sem GPU.
  - "mms":  facebook/mms-tts-<idioma> (VITS) -> voz simples, gera em segundos.

Otimizações aplicadas:
  - Carregamento preguiçoso (lazy) e único de cada modelo, mantido em memória.
  - Lock global: uma síntese por vez (evita estourar RAM/CPU com requisições paralelas).
  - Cache em disco dos áudios gerados (hash de motor + idioma + voz + texto).
  - Textos longos são divididos em frases (o Bark gera no máximo ~13 s por chamada).
  - torch.inference_mode() e número de threads ajustado à CPU.
"""
import hashlib
import io
import os
import re
import threading
import time
from pathlib import Path

import numpy as np
import torch
from flask import Flask, jsonify, request, send_file
from flask_cors import CORS
from scipy.io import wavfile

# Importados no topo (e não dentro das funções): o import preguiçoso do transformers
# não é seguro quando duas threads o disparam ao mesmo tempo.
from transformers import AutoProcessor, AutoTokenizer, BarkModel, VitsModel

BARK_MODEL = os.getenv("BARK_MODEL", "suno/bark-small")
CACHE_DIR = Path(os.getenv("AUDIO_CACHE_DIR", Path(__file__).parent / "audio_cache"))
CACHE_DIR.mkdir(parents=True, exist_ok=True)
MAX_CHARS = int(os.getenv("TTS_MAX_CHARS", "600"))
BARK_MAX_CHARS = int(os.getenv("BARK_MAX_CHARS", "300"))

torch.set_num_threads(int(os.getenv("TORCH_THREADS", os.cpu_count() or 4)))

# Modelos MMS-TTS (Meta, Massively Multilingual Speech) por idioma
MMS_MODELS = {
    "pt": "facebook/mms-tts-por",
    "en": "facebook/mms-tts-eng",
    "es": "facebook/mms-tts-spa",
    "fr": "facebook/mms-tts-fra",
    "de": "facebook/mms-tts-deu",
}
# Vozes pré-definidas do Bark por idioma
BARK_VOICES = {
    "pt": ["v2/pt_speaker_0", "v2/pt_speaker_1", "v2/pt_speaker_2", "v2/pt_speaker_3"],
    "en": ["v2/en_speaker_6", "v2/en_speaker_9", "v2/en_speaker_0"],
    "es": ["v2/es_speaker_0", "v2/es_speaker_1"],
    "fr": ["v2/fr_speaker_1", "v2/fr_speaker_0"],
    "de": ["v2/de_speaker_0", "v2/de_speaker_3"],
    "it": ["v2/it_speaker_0", "v2/it_speaker_2"],
}

app = Flask(__name__)
CORS(app)

_models = {}
_load_locks = {}  # um lock por modelo: carregar o Bark não bloqueia o MMS
_load_locks_guard = threading.Lock()
_infer_lock = threading.Lock()  # uma inferência por vez (o carregamento fica fora dele)
_status = {}


def _load(key, loader):
    if key in _models:
        return _models[key]
    with _load_locks_guard:
        lock = _load_locks.setdefault(key, threading.Lock())
    with lock:
        if key not in _models:
            t0 = time.time()
            _status[key] = {"state": "carregando"}
            app.logger.warning("Carregando modelo %s...", key)
            _models[key] = loader()
            _status[key] = {"state": "pronto", "load_s": round(time.time() - t0, 1)}
            app.logger.warning("Modelo %s pronto em %.1fs", key, time.time() - t0)
        return _models[key]


def get_bark():
    def loader():
        processor = AutoProcessor.from_pretrained(BARK_MODEL)
        model = BarkModel.from_pretrained(BARK_MODEL, torch_dtype=torch.float32).eval()
        return processor, model

    return _load(BARK_MODEL, loader)


def get_mms(lang):
    name = MMS_MODELS[lang]

    def loader():
        return AutoTokenizer.from_pretrained(name), VitsModel.from_pretrained(name).eval()

    return _load(name, loader)


def split_sentences(text, max_len):
    """Divide em frases e agrupa frases curtas até max_len caracteres."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?;])\s+|\n+", text) if s.strip()]
    chunks, current = [], ""
    for s in sentences:
        if current and len(current) + len(s) + 1 > max_len:
            chunks.append(current)
            current = s
        else:
            current = f"{current} {s}".strip()
    if current:
        chunks.append(current)
    return chunks


@torch.inference_mode()
def synth_bark(text, lang, voice):
    processor, model = get_bark()
    voice = voice or BARK_VOICES.get(lang, BARK_VOICES["en"])[0]
    sr = model.generation_config.sample_rate
    silence = np.zeros(int(0.25 * sr), dtype=np.float32)
    pieces = []
    for chunk in split_sentences(text, 180):
        inputs = processor(chunk, voice_preset=voice, return_tensors="pt")
        audio = model.generate(**inputs, pad_token_id=processor.tokenizer.pad_token_id)
        pieces += [audio.cpu().numpy().squeeze().astype(np.float32), silence]
    return np.concatenate(pieces), sr, BARK_MODEL, voice


@torch.inference_mode()
def synth_mms(text, lang):
    tokenizer, model = get_mms(lang)
    sr = model.config.sampling_rate
    silence = np.zeros(int(0.2 * sr), dtype=np.float32)
    pieces = []
    for chunk in split_sentences(text, 250):
        inputs = tokenizer(chunk, return_tensors="pt")
        wav = model(**inputs).waveform
        pieces += [wav.cpu().numpy().squeeze().astype(np.float32), silence]
    return np.concatenate(pieces), sr, MMS_MODELS[lang], None


def to_wav_bytes(audio, sr):
    peak = float(np.max(np.abs(audio))) or 1.0
    pcm = (audio / peak * 0.95 * 32767).astype(np.int16)  # normaliza volume
    buf = io.BytesIO()
    wavfile.write(buf, sr, pcm)
    return buf.getvalue()


@app.get("/health")
def health():
    return jsonify(
        ok=True,
        service="tts-flask",
        device="cuda" if torch.cuda.is_available() else "cpu",
        threads=torch.get_num_threads(),
        models=_status,
        cached_files=len(list(CACHE_DIR.glob("*.wav"))),
    )


@app.get("/voices")
def voices():
    return jsonify(
        engines={
            "mms": {"label": "Rápido (MMS-TTS)", "languages": list(MMS_MODELS)},
            "bark": {"label": "Expressivo (Bark)", "languages": list(BARK_VOICES), "voices": BARK_VOICES},
        }
    )


@app.post("/tts")
def tts():
    data = request.get_json(silent=True) or {}
    text = (data.get("text") or "").strip()
    lang = data.get("lang", "pt")
    engine = data.get("engine", "mms")
    voice = data.get("voice")

    if not text:
        return jsonify(error='Campo "text" é obrigatório'), 400
    if engine not in ("mms", "bark"):
        return jsonify(error="Motor inválido (use 'mms' ou 'bark')"), 400
    if engine == "mms" and lang not in MMS_MODELS:
        return jsonify(error=f"Idioma '{lang}' não disponível no motor rápido. Use o Bark."), 400
    if engine == "bark" and lang not in BARK_VOICES:
        return jsonify(error=f"Idioma '{lang}' não disponível no Bark."), 400
    limit = BARK_MAX_CHARS if engine == "bark" else MAX_CHARS
    if len(text) > limit:
        return jsonify(error=f"Texto muito longo para o motor {engine} (máx. {limit} caracteres)"), 413

    key = hashlib.sha256(f"{engine}|{lang}|{voice}|{text}".encode()).hexdigest()[:24]
    cached = CACHE_DIR / f"{key}.wav"
    headers = {"x-audio-engine": engine}

    if cached.exists():
        headers.update({"x-cache": "HIT", "x-generation-ms": "0"})
        resp = send_file(cached, mimetype="audio/wav")
        resp.headers.update(headers)
        return resp

    t0 = time.time()
    try:
        # Carrega (ou baixa) o modelo ANTES de entrar na fila de inferência
        get_bark() if engine == "bark" else get_mms(lang)
        with _infer_lock:
            if engine == "bark":
                audio, sr, model_name, _ = synth_bark(text, lang, voice)
            else:
                audio, sr, model_name, _ = synth_mms(text, lang)
    except Exception as exc:  # noqa: BLE001
        app.logger.exception("Falha na síntese")
        return jsonify(error=f"Falha na síntese de áudio: {exc}"), 500

    wav = to_wav_bytes(audio, sr)
    cached.write_bytes(wav)
    elapsed = int((time.time() - t0) * 1000)
    app.logger.warning("Áudio %s/%s gerado em %d ms (%d chars)", engine, lang, elapsed, len(text))
    headers.update({"x-cache": "MISS", "x-generation-ms": str(elapsed), "x-audio-model": model_name})
    return wav, 200, {"Content-Type": "audio/wav", **headers}


if __name__ == "__main__":
    if os.getenv("WARMUP", "true").lower() == "true":
        threading.Thread(target=lambda: get_mms("pt"), daemon=True).start()
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), threaded=True)
