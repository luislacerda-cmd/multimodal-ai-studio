# 🎧 Multimodal AI Studio

**Plataforma de geração, tradução e síntese de conteúdo com IA, usando apenas modelos públicos executados localmente, sem GPU.**

Envie uma imagem: a plataforma **gera uma legenda descritiva** (no navegador), **traduz** para outro idioma (Node.js) e **narra o texto em áudio** (Python/Flask). Ela também tem um **assistente com RAG** que responde perguntas sobre uma base de conhecimento própria, citando as fontes.

> Projeto acadêmico da disciplina *IA Generativa Avançada* (UniFECAF), por **Luis Henrique Lacerda** (RA 115120). A empresa "EduVerso" e os dados da base de conhecimento são fictícios.

---

## 1. Problema e solução

**Problema.** Professores e escolas têm dificuldade para produzir materiais acessíveis. Imagens precisam de descrição (texto alternativo) para estudantes com deficiência visual, conteúdos precisam de tradução para estudantes estrangeiros, e textos precisam de versão em áudio para quem tem baixa visão ou dislexia. As soluções prontas costumam ser **pagas**, **exigem internet constante** e **enviam dados de estudantes para terceiros**.

**Solução.** Uma aplicação web própria que combina quatro capacidades de IA num único fluxo:

| Capacidade | Onde roda | Modelo público |
|---|---|---|
| 🖼️ Legenda de imagem (*image-to-text*) | **Navegador** (Transformers.js, Web Worker) | `Xenova/vit-gpt2-image-captioning` |
| 🌐 Tradução (6 idiomas) | **Node.js** (Transformers.js + ONNX Runtime) | `Xenova/nllb-200-distilled-600M` |
| 🔊 Síntese de fala, motor expressivo | **Python/Flask** (🤗 Transformers + PyTorch CPU) | `suno/bark-small` |
| 🔊 Síntese de fala, motor rápido | **Python/Flask** | `facebook/mms-tts-por` (+ eng, spa, fra, deu) |
| 📚 RAG: embeddings | **Node.js** | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` |
| 📚 RAG: geração de resposta | **Node.js** | `onnx-community/Qwen2.5-1.5B-Instruct` |

Todos os modelos são baixados do Hugging Face **uma única vez** e depois rodam offline.

---

## 2. Arquitetura

```
┌──────────────────────────── Navegador ────────────────────────────┐
│  React (Vite)                                                     │
│   ├─ Estúdio: upload ─► Web Worker ─► Transformers.js (ViT-GPT2)  │  ← legenda gerada
│   │                                     WASM/q8 ou WebGPU          │    no próprio navegador
│   └─ Base de conhecimento (chat)                                  │
└───────────────┬───────────────────────────────────────────────────┘
                │  HTTP/JSON  /api/*   (Nginx no Docker | proxy do Vite em dev)
┌───────────────▼──────────────── Node.js (Express) :3001 ──────────┐
│  API gateway                                                      │
│   ├─ POST /api/translate   ─► NLLB-200 (ONNX q8, fila + cache LRU)│
│   ├─ POST /api/rag/ask     ─► embeddings ─► SQLite (vetores)      │
│   │                            ─► top-k + bônus lexical ─► Qwen2.5│
│   ├─ GET  /api/rag/documents · POST /api/rag/reindex · /search    │
│   ├─ POST /api/tts         ─► repassa ao Flask, devolve WAV       │
│   └─ GET  /api/health      ─► status de modelos, memória e Flask  │
└───────────────┬───────────────────────────────────────────────────┘
                │  HTTP/JSON → audio/wav
┌───────────────▼──────────────── Python/Flask :5000 ───────────────┐
│   ├─ POST /tts   engine=bark ─► suno/bark-small (voz expressiva)  │
│   │              engine=mms  ─► facebook/mms-tts-* (VITS, rápido) │
│   ├─ GET  /voices · GET /health                                   │
│   └─ cache em disco dos áudios (hash do texto)                    │
└───────────────────────────────────────────────────────────────────┘
```

**Por que dividir assim?**
- **Legenda no navegador:** a imagem do estudante nunca sai do computador do usuário (privacidade/LGPD) e o servidor não gasta CPU com visão computacional.
- **Node.js como gateway:** é o único ponto de entrada do frontend. Ele centraliza validação, tratamento de erros, CORS e logs, e roda os modelos ONNX de texto (tradução e RAG) com Transformers.js.
- **Flask para áudio:** Bark e MMS dependem do ecossistema PyTorch. Isolar esse serviço permite escalá-lo ou movê-lo para uma máquina com GPU sem alterar o resto.

### Estrutura de pastas

```
multimodal-ai-studio/
├── frontend/              React + Vite + Transformers.js (Web Worker)
│   ├── src/captionWorker.js   modelo de legenda rodando no navegador
│   ├── src/components/        Studio, KnowledgeChat, AudioControls, StatusBar
│   ├── nginx.conf / Dockerfile
├── api/                   Node.js + Express
│   ├── src/server.js          rotas / gateway
│   ├── src/translate.js       tradução NLLB-200
│   ├── src/rag.js             ingestão, busca vetorial (SQLite) e geração
│   ├── src/models.js          carregamento lazy, filas, cache LRU
│   └── Dockerfile
├── tts-service/           Python + Flask (Bark e MMS-TTS)
│   ├── app.py / requirements.txt / Dockerfile
├── knowledge/             base de conhecimento (.md), editável
├── docs/                  parte teórica, roteiro do vídeo, exemplos e capturas
└── docker-compose.yml
```

---

## 3. Modelos públicos utilizados

| Modelo | Tarefa | Tamanho aprox. | Fonte |
|---|---|---|---|
| ViT-GPT2 image captioning (ONNX, q8) | Imagem → legenda em inglês | ~250 MB | <https://huggingface.co/Xenova/vit-gpt2-image-captioning> |
| NLLB-200 distilled 600M (ONNX, q8) | Tradução multilíngue (200 idiomas) | ~900 MB | <https://huggingface.co/Xenova/nllb-200-distilled-600M> |
| Bark small | Texto → fala expressiva (multilíngue) | ~1,7 GB | <https://huggingface.co/suno/bark-small> |
| MMS-TTS (VITS) | Texto → fala rápida, um modelo por idioma | ~145 MB cada | <https://huggingface.co/facebook/mms-tts-por> |
| Paraphrase multilingual MiniLM-L12-v2 (ONNX, q8) | Embeddings de frases (PT/EN/…) | ~120 MB | <https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2> |
| Qwen2.5 1.5B Instruct (ONNX, q4) | Geração da resposta do RAG | ~1,2 GB | <https://huggingface.co/onnx-community/Qwen2.5-1.5B-Instruct> |

**Critérios de escolha:** licença aberta, versão ONNX/quantizada disponível (roda em CPU), suporte a português e o menor tamanho que entrega qualidade aceitável. Os detalhes estão em [`docs/PARTE-TEORICA.md`](docs/PARTE-TEORICA.md).

---

## 4. Tecnologias

- **Frontend:** React 19, Vite 8, `@huggingface/transformers` (Transformers.js v4), Web Workers, WebAssembly/WebGPU
- **Backend:** Node.js 24+, Express 5, Transformers.js (onnxruntime-node), `node:sqlite` (SQLite embutido no Node)
- **Áudio:** Python 3.11+, Flask 3, 🤗 Transformers 4.x, PyTorch (CPU), SciPy, Gunicorn
- **Infra:** Docker, Docker Compose, Nginx

---

## 5. Como executar

### Opção A: Docker (recomendado)

Pré-requisito: [Docker Desktop](https://www.docker.com/products/docker-desktop/) com pelo menos **16 GB de RAM** reservados para a VM (Settings → Resources → Memory limit; o padrão de 2 GB não é suficiente). A API usa ~5 GB parada e chega a ~7 GB durante a inferência; o serviço de voz chega a ~2 GB com o Bark.

```bash
docker compose up --build
```

Acesse **http://localhost:8080**.

> Na primeira execução, os modelos são baixados (~4 GB no total) e ficam salvos em volumes Docker. As próximas inicializações são rápidas (~12 s para carregar todos os modelos).

Variáveis opcionais (arquivo `.env` na raiz, ver `.env.example`):

| Variável | Padrão | Descrição |
|---|---|---|
| `RAG_USE_LLM` | `true` | `false` = RAG só recupera e mostra o trecho mais relevante (mais leve) |
| `LLM_MODEL` | `onnx-community/Qwen2.5-1.5B-Instruct` | `onnx-community/Qwen2.5-0.5B-Instruct` = ~4× mais rápido, porém erra mais |
| `BARK_MODEL` | `suno/bark-small` | `suno/bark` = qualidade maior, bem mais lento |
| `TORCH_THREADS` | `6` | threads de CPU para o PyTorch |

### Opção B: execução manual (desenvolvimento)

Requisitos: Node.js ≥ 22.13 e Python ≥ 3.10. Use três terminais:

**1) Serviço de áudio (Python/Flask), porta 5000**
```bash
cd tts-service
python -m venv .venv
# Windows: .venv\Scripts\activate   |   Linux/macOS: source .venv/bin/activate
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
python app.py
```

**2) Backend (Node.js), porta 3001**
```bash
cd api
npm install
npm start          # TTS_URL=http://localhost:5000 é o padrão
```

**3) Frontend (React), porta 5173**
```bash
cd frontend
npm install
npm run dev
```

Acesse **http://localhost:5173**. O Vite encaminha `/api` para o Node.js.

### Adicionando documentos à base de conhecimento

Coloque arquivos `.md` ou `.txt` em `knowledge/` e clique em **Reindexar base** na interface, ou rode `npm run reindex` em `api/`. Apenas arquivos alterados são reprocessados (hash SHA-256).

---

## 6. API

| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| GET | `/api/health` | — | status do Node, memória, modelos e Flask |
| GET | `/api/languages` | — | idiomas suportados |
| POST | `/api/translate` | `{ text, source:"en", target:"pt" }` | `{ translation, cached, ms }` |
| POST | `/api/rag/ask` | `{ question }` | `{ answer, sources[], mode, timings }` |
| POST | `/api/rag/search` | `{ query, topK? }` | `{ results[] }` (só recuperação) |
| GET | `/api/rag/documents` | — | documentos indexados |
| POST | `/api/rag/reindex` | — | reprocessa a base |
| POST | `/api/tts` | `{ text, lang:"pt", engine:"mms"\|"bark", voice? }` | `audio/wav` |

---

## 7. Exemplos de entradas e saídas

Medido num notebook Ryzen 7 4800H, 32 GB de RAM, sem GPU, com os modelos já baixados. Os arquivos de exemplo ficam em [`docs/exemplos/`](docs/exemplos/).

Exemplo do fluxo completo:

| Etapa | Saída |
|---|---|
| Imagem | [`docs/exemplos/cachorro.jpg`](docs/exemplos/cachorro.jpg) (cachorro de coleira vermelha) |
| Legenda (ViT-GPT2, navegador) | *"a dog with a red collar and a green tag"* · 2,9 s |
| Tradução (NLLB-200 → PT) | *"um cão com um colarinho vermelho e uma etiqueta verde"* · 2,9 s |
| Áudio MMS-TTS | 1,4 s |
| Áudio Bark | [`docs/exemplos/teste-bark.wav`](docs/exemplos/teste-bark.wav) · ~88 s em CPU |

Exemplo de RAG:

> **Pergunta:** Quanto tempo dura o teste gratuito?
> **Resposta:** O teste gratuito dura 30 dias. Após esse período, a escola tem até 15 dias para escolher um plano ou os dados serão excluídos.
> **Fonte:** *Planos e preços da EduVerso › Teste gratuito*

---

## 8. Evidências de funcionamento

Capturas da aplicação rodando via Docker Compose em `http://localhost:8080` (notebook Ryzen 7 4800H, sem GPU). Os arquivos ficam em [`docs/screenshots/`](docs/screenshots/).

**1. Upload da imagem.** A barra inferior mostra os dois serviços online e os cinco modelos carregados.

![Upload da imagem no Estúdio](docs/screenshots/01-upload-imagem.jpg)

**2. Legenda gerada no navegador (ViT-GPT2, WebAssembly q8, inferência 2,8 s) e traduzida pelo NLLB-200 no Node.js.**

![Legenda e tradução](docs/screenshots/02-legenda-traducao.jpg)

**3. Síntese de fala no Flask (MMS-TTS, 1,5 s), com player e download do WAV.**

![Síntese de fala](docs/screenshots/03-sintese-fala.jpg)

**4. RAG: resposta do Qwen2.5 baseada nos trechos recuperados do SQLite, com fontes e relevância.**

![Resposta do RAG com fontes](docs/screenshots/04-rag-resposta-fontes.jpg)

**5. RAG: pergunta fora da base. Nenhum trecho passa do limiar de relevância, então o sistema não inventa uma resposta.**

![Pergunta fora da base](docs/screenshots/05-rag-fora-da-base.jpg)

**6. Containers em execução** (saída de `docker compose ps`):

```
NAME                              SERVICE    STATUS                 PORTS
multimodal-ai-studio-api-1        api        Up 2 hours (healthy)   3001/tcp
multimodal-ai-studio-frontend-1   frontend   Up 2 hours             0.0.0.0:8080->80/tcp, [::]:8080->80/tcp
multimodal-ai-studio-tts-1        tts        Up 2 hours (healthy)   5000/tcp
```

Vídeo pitch: _(link do vídeo aqui)_

---

## 9. Otimizações aplicadas

- **Quantização:** modelos ONNX em `q8`/`q4` são ~4× menores e mais rápidos em CPU.
- **Processamento distribuído:** a visão computacional roda no navegador do usuário, e o servidor cuida só de texto e áudio.
- **Web Worker:** o modelo de legenda não trava a interface.
- **Lazy loading + singleton:** cada modelo é carregado uma vez e mantido em memória. Há *warm-up* opcional na inicialização.
- **Filas de inferência:** uma inferência por vez por modelo, o que evita picos de RAM em requisições simultâneas.
- **Caches:** LRU de traduções (Node), cache em disco de áudios por hash (Flask), cache de modelos no navegador (Cache Storage) e em volumes Docker.
- **Indexação incremental:** o RAG só reprocessa documentos alterados. Os embeddings ficam persistidos em SQLite.
- **Dois motores de voz:** MMS (segundos) para uso cotidiano e Bark (minutos em CPU) quando a expressividade importa.
- **Textos longos divididos em frases** para tradução e síntese, respeitando os limites de contexto dos modelos.
- **Docker:** PyTorch somente CPU (imagem menor), build multi-stage do React (~50 MB), limites de memória por serviço.

---

## 10. Limitações conhecidas

- A legenda é gerada em inglês, porque o ViT-GPT2 foi treinado com o COCO Captions. Por isso a tradução vem logo em seguida.
- O Bark em CPU leva de 1 a 5 minutos por frase. Em GPU leva segundos.
- LLMs pequenos (Qwen2.5 0.5B/1.5B) **erram cálculos**. Exemplo: "40% de desconto sobre R$ 14,90" virou R$ 9,76, quando o certo é R$ 8,94. O RAG mitiga isso restringindo o modelo ao contexto recuperado e exibindo as fontes para conferência.

## Licença

Código sob licença MIT. Cada modelo segue a licença do respectivo repositório no Hugging Face.
