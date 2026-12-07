# Multimodal AI Studio: Parte Teórica (Análise e Discussão)

**Instituição:** UniFECAF · **Disciplina:** IA Generativa Avançada
**Aluno:** Luis Henrique Lacerda · **RA:** 115120
**Repositório:** <https://github.com/luislacerda-cmd/multimodal-ai-studio> · **Vídeo pitch:** _[link]_

---

## 1. Contextualização do desafio

Produzir material didático acessível ainda é um trabalho manual e caro. Um mesmo conteúdo precisa de várias formas. Para o estudante com deficiência visual, cada imagem precisa de uma **descrição textual**. Para o estudante estrangeiro, o texto precisa de **tradução**. Para quem tem baixa visão, dislexia ou pouca fluência leitora, o conteúdo precisa de uma **versão em áudio**. Na prática, o professor recorre a ferramentas diferentes para cada etapa. Muitas são pagas, exigem conexão constante e enviam imagens e textos (às vezes com dados de menores de idade) para servidores de terceiros, o que levanta questões de **custo, dependência e privacidade (LGPD)**.

O **Multimodal AI Studio** foi pensado para a EduVerso, uma empresa fictícia de tecnologia educacional. Ele resolve esse problema reunindo num só fluxo quatro capacidades de IA:

1. **Visão computacional:** gera automaticamente a legenda de uma imagem.
2. **Tradução automática:** converte o texto para outro idioma.
3. **Síntese de fala:** transforma o texto em áudio.
4. **Recuperação de conhecimento (RAG):** responde perguntas com base em documentos próprios da instituição.

Combinar essas capacidades numa única aplicação tem valor porque **a saída de um modelo vira a entrada do próximo** (imagem → texto → texto traduzido → áudio). O resultado é uma experiência contínua que nenhum modelo isolado oferece. O usuário não precisa saber quais modelos existem: ele envia uma imagem e recebe uma descrição narrada no idioma desejado.

---

## 2. Modelos públicos de IA

Todos os modelos foram selecionados no **Hugging Face Hub** com quatro critérios:

- **(a)** licença aberta;
- **(b)** execução viável em **CPU** de computador comum, de preferência com versão **ONNX quantizada**;
- **(c)** suporte ao **português**;
- **(d)** melhor relação qualidade/tamanho.

| Etapa | Modelo | Arquitetura | Onde executa | Justificativa |
|---|---|---|---|---|
| Legenda | `Xenova/vit-gpt2-image-captioning` | Encoder visual **ViT** + decoder de linguagem **GPT-2**, treinado no COCO Captions | **Navegador** (Transformers.js, WASM, q8) | Pequeno (~250 MB quantizado), já convertido para ONNX e testado com Transformers.js. Rodar no navegador garante que a imagem **não sai do computador do usuário**. |
| Tradução | `Xenova/nllb-200-distilled-600M` | Transformer **encoder-decoder** (seq2seq) da Meta, *No Language Left Behind* | **Node.js** (Transformers.js + onnxruntime-node, q8) | Um único modelo traduz entre **200 idiomas** (inclusive PT-BR). A versão destilada de 600M parâmetros é o menor NLLB com boa qualidade. |
| Voz expressiva | `suno/bark-small` | Transformer **generativo de áudio** em 3 estágios (semântico → *coarse* → *fine*, decodificado pelo codec EnCodec) | **Python/Flask** (PyTorch CPU) | Indicado no enunciado. Gera fala **natural e multilíngue**, com entonação e vozes pré-definidas em português (`v2/pt_speaker_*`). |
| Voz rápida | `facebook/mms-tts-por` (+ eng/spa/fra/deu) | **VITS** (*end-to-end* TTS não autorregressivo) do projeto *Massively Multilingual Speech* | **Python/Flask** | Gera áudio em **~1 segundo** em CPU. Complementa o Bark, que é lento sem GPU. |
| Embeddings (RAG) | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | **Sentence-Transformer** (MiniLM, 384 dimensões) | **Node.js** (q8) | Multilíngue, leve (~120 MB) e bom para busca semântica em português. |
| Geração (RAG) | `onnx-community/Qwen2.5-1.5B-Instruct` (alternativa: 0.5B) | **LLM decoder-only** com ajuste por instruções | **Node.js** (q4) | LLM aberto com bom desempenho em português para o tamanho. Na quantização de 4 bits cabe em ~1,5 GB de RAM. |

**Processamento local vs. serviços externos.** Optou-se por **100% de processamento local**. Os modelos são baixados do Hugging Face uma única vez e depois rodam offline. Isso elimina custo por requisição, protege os dados dos estudantes e permite usar a plataforma em escolas com internet instável. O custo é um desempenho menor que o de APIs comerciais com GPU, discutido na Seção 6. A arquitetura permite trocar qualquer modelo por um serviço externo (por exemplo, uma API de LLM) apenas alterando o módulo correspondente.

---

## 3. Arquitetura da solução

A aplicação segue uma arquitetura de **microsserviços** com três componentes, cada um na tecnologia mais adequada à sua função:

```
React (navegador) ──/api──► Node.js/Express (gateway) ──HTTP──► Python/Flask (áudio)
   │ Transformers.js            │ Transformers.js                 │ PyTorch + 🤗 Transformers
   │ ViT-GPT2 (legenda)         │ NLLB-200, MiniLM, Qwen2.5        │ Bark, MMS-TTS
   │ Web Worker                 │ SQLite (vetores do RAG)          │ cache de áudios
```

- **Frontend (React + Vite).** É a interface do usuário: envio de imagens (arrastar e soltar), visualização e edição da legenda, escolha do idioma, tradução, geração e reprodução do áudio, e o chat da base de conhecimento. O modelo de legenda roda num **Web Worker**, uma *thread* separada do navegador, para que a interface não trave durante o download e a inferência.
- **Backend (Node.js + Express).** Funciona como **API gateway**: é o único serviço que o frontend acessa (`/api/*`). Valida entradas, trata erros, registra tempos de resposta e expõe rotas REST para tradução (`/api/translate`), RAG (`/api/rag/ask`, `/search`, `/documents`, `/reindex`), áudio (`/api/tts`) e saúde (`/api/health`). Executa os modelos de texto com Transformers.js e **repassa** as requisições de áudio ao Flask, devolvendo o WAV ao navegador.
- **Serviço de áudio (Python + Flask).** Microsserviço especializado em síntese de fala. Expõe `/tts`, `/voices` e `/health`. Fica isolado porque o Bark depende do ecossistema PyTorch e é o componente mais pesado, que pode ser escalado ou movido para uma máquina com GPU de forma independente.

**Comunicação.** Todos os serviços conversam por **HTTP/JSON**, e o áudio trafega como `audio/wav` binário. Em desenvolvimento, o Vite faz proxy de `/api` para o Node. No Docker, o **Nginx** serve o React compilado e encaminha `/api` ao container do Node, que alcança o Flask pela rede interna do Docker Compose (`http://tts:5000`). Metadados como tempo de geração, modelo usado e *cache hit* viajam em cabeçalhos HTTP (`x-generation-ms`, `x-audio-model`, `x-cache`) e aparecem na interface.

---

## 4. Processamento multimodal

**4.1 Legenda de imagens (imagem → texto).** A imagem selecionada é enviada ao Web Worker como `Blob` e convertida para `RawImage`. O pipeline `image-to-text` do Transformers.js redimensiona e normaliza a imagem (224×224). O **ViT** divide a imagem em *patches* de 16×16 e gera uma representação vetorial por *self-attention*, e o **GPT-2** decodifica essa representação, token a token, numa frase em inglês (ex.: *"a dog running through the grass with a frisbee"*). O usuário pode editar a legenda antes de seguir, o que reforça a **revisão humana** recomendada para textos alternativos.

**4.2 Tradução (texto → texto).** O frontend envia a legenda ao Node, que divide o texto em frases e as passa ao **NLLB-200** com os códigos de idioma FLORES-200 (`eng_Latn` → `por_Latn`, `spa_Latn` etc.). O encoder lê a frase de origem e o decoder gera a tradução condicionada ao *token* do idioma de destino. Resultado: *"Um cão correndo pela grama com um frisbee."* As traduções ficam num cache LRU: a mesma frase é devolvida em ~0,1 s na segunda vez.

**4.3 Síntese de fala (texto → áudio).** O texto traduzido vai ao Flask (via Node) com o motor escolhido:
- **Bark:** um modelo *text-to-semantic* gera tokens semânticos a partir do texto e de uma voz pré-definida. Dois transformers convertem esses tokens em códigos acústicos do **EnCodec**, que são decodificados em forma de onda a 24 kHz. Por ser **autorregressivo em três estágios**, produz fala expressiva, mas é lento em CPU.
- **MMS-TTS (VITS):** gera a forma de onda diretamente (*end-to-end*, não autorregressivo, com *flow* e *vocoder* HiFi-GAN integrados), por isso é muito mais rápido.

Textos longos são divididos em frases e concatenados com pequenas pausas, o volume é normalizado e o resultado é gravado em WAV (PCM 16 bits).

**4.4 Encadeamento.** Com a opção "traduzir automaticamente", basta enviar a imagem: legenda e tradução saem em sequência, e o áudio fica a um clique. Cada etapa mostra o modelo usado e o tempo gasto.

---

## 5. Integração com dados externos (RAG)

A plataforma tem um **assistente** que responde perguntas sobre uma **base de conhecimento própria**: documentos Markdown sobre planos, guia de uso, acessibilidade e privacidade. Ele usa **RAG (*Retrieval-Augmented Generation*)** para não depender só do conhecimento prévio do LLM, que não conhece a EduVerso e poderia inventar respostas.

**Pipeline implementado:**

1. **Ingestão e *chunking*.** Cada documento é dividido por seção (títulos `##`). Seções longas são quebradas por parágrafos (~700 caracteres, com sobreposição de um parágrafo). Cada trecho recebe o título do documento e da seção como contexto.
2. **Embeddings.** Cada trecho é convertido num vetor de 384 dimensões pelo **MiniLM multilíngue** (*mean pooling* + normalização).
3. **Armazenamento.** Trechos e vetores são gravados num **banco SQLite** (módulo nativo `node:sqlite`), nas tabelas `documents` e `chunks`. Um *hash* SHA-256 de cada arquivo garante **indexação incremental**: só documentos alterados são reprocessados.
4. **Recuperação (busca híbrida).** A pergunta é convertida em vetor e comparada com todos os trechos por **similaridade de cosseno** (produto escalar de vetores normalizados). A pontuação final é `0,8 × semântica + 0,2 × léxica`, em que a parte léxica é a fração de palavras-chave da pergunta presentes no trecho. Retornam os *top-4* acima de um limiar mínimo (0,3).
5. **Geração aumentada.** Os trechos recuperados entram no *prompt* do **Qwen2.5-1.5B**, seguidos da pergunta e de regras explícitas: responder **somente** com base nos trechos, repetir valores exatamente, não fazer contas e, se não houver informação, dizer "Não encontrei essa informação na base de conhecimento".
6. **Transparência.** A interface mostra as **fontes** (documento › seção e relevância), o modo usado e os tempos de busca e geração. A resposta também pode ser narrada em áudio.

**Exemplos observados:**
- *"As imagens enviadas ficam salvas em algum servidor?"* recupera a seção *Privacidade dos dados (LGPD)* (relevância 0,65).
- *"Qual é a capital da Austrália?"* não tem trecho relevante acima do limiar, então o sistema responde que não encontrou a informação **sem chamar o LLM**, evitando alucinação.

Com 24 trechos, a busca vetorial leva **~7 ms**. Para bases maiores, o SQLite pode ser substituído por um banco vetorial (pgvector, Chroma, Qdrant), mantendo a mesma interface `search()`.

---

## 6. Desempenho e otimização

Rodar seis modelos de IA num computador comum, **sem GPU**, foi o principal desafio técnico. Medições feitas num notebook AMD Ryzen 7 4800H, 32 GB de RAM, sem GPU dedicada:

| Operação | Tempo medido |
|---|---|
| Legenda ViT-GPT2 no navegador (WASM q8) | ~3 s · carregar modelo do cache do navegador: 3,6 s (1º download: ~8 min) |
| Busca vetorial no RAG (24 trechos) | ~7 ms |
| Tradução NLLB (1–2 frases, modelo já carregado) | ~3–4,5 s · com cache: ~0,1 s · carregar do disco: 6 s |
| Voz rápida MMS-TTS (1 frase) | ~1,4 s |
| Voz expressiva Bark-small (1 frase) | ~88 s (+ 34 s para carregar o modelo) |
| Resposta RAG com Qwen2.5-0.5B (q4) | ~3,5 s, porém inventou um preço |
| Resposta RAG com Qwen2.5-1.5B (q4) | ~11–27 s, respostas fiéis ao contexto |
| Primeiro download de todos os modelos | ~5 GB (uma única vez) |

**Trade-off do LLM.** O Qwen 0.5B foi ~4× mais rápido, mas respondeu "R$ 4,90" para o preço do plano, um valor que não existe na base. O 1.5B passou a responder corretamente as perguntas factuais ("O teste gratuito dura 30 dias…"), mas **ainda erra cálculos** (aplicou 40% de desconto sobre R$ 14,90 e respondeu R$ 9,76, quando o correto é R$ 8,94). Isso mostra que o RAG resolve o problema do **conhecimento** (o modelo passa a saber os fatos), mas não o de **raciocínio**. Duas medidas ajudaram: colocar as regras junto da pergunta (modelos pequenos seguem melhor instruções próximas) e exibir as fontes para o usuário conferir. Uma evolução natural seria calcular valores por código (*tool calling*) em vez de deixar o LLM fazer a conta.

**Desafios e estratégias:**

- **Memória.** Os modelos somam vários GB. Para reduzir:
  - **quantização** (pesos em 8 bits, e 4 bits no LLM), que reduz o tamanho em ~4×;
  - **carregamento preguiçoso** (cada modelo só é carregado quando usado);
  - **instância única** reaproveitada entre requisições;
  - no Docker, **limites de memória** por container.
- **Tempo de resposta.**
  - **Pré-aquecimento** (*warm-up*) dos modelos na inicialização.
  - **Caches** em várias camadas: traduções (LRU), áudios (disco, por *hash*), modelos (Cache Storage do navegador e volumes Docker).
  - **Dois motores de voz**, para o usuário escolher entre velocidade (MMS) e expressividade (Bark).
- **Execução sem GPU.**
  - Distribuição da carga: a **visão computacional roda no navegador** do usuário (WebAssembly com SIMD/threads, e WebGPU opcional quando disponível), e o servidor fica livre para texto e áudio.
  - **Filas de inferência** (uma por modelo) evitam que requisições simultâneas disputem CPU e estourem a memória.
  - O PyTorch usa todas as threads da CPU (`torch.set_num_threads`) com `inference_mode()`.
  - Textos longos são divididos em frases, o que respeita o limite do Bark (~13 s de áudio por geração) e do NLLB.
- **Containerização.**
  - Cada serviço tem seu **Dockerfile**, orquestrados pelo **Docker Compose**, o que garante que a solução rode igual em qualquer máquina.
  - Build **multi-stage** do React: imagem final Nginx de ~50 MB.
  - PyTorch **somente CPU**: imagem ~5× menor que a versão CUDA.
  - **Volumes** persistem modelos, banco e áudios entre reinicializações.
  - *Healthchecks* e `restart: unless-stopped` dão resiliência.

---

## 7. Reflexão final: evolução para produto

O protótipo valida a ideia central: **modelos públicos, integrados e otimizados, já entregam valor real em hardware comum**. Para virar um produto comercial, a plataforma poderia evoluir em seis frentes:

- **Novos modelos.**
  - Trocar o ViT-GPT2 por modelos visão-linguagem mais recentes (Florence-2, SmolVLM, Qwen2-VL), que geram descrições detalhadas **diretamente em português** e respondem perguntas sobre a imagem (VQA).
  - Usar Whisper para o caminho inverso (fala → texto).
  - Usar OCR para extrair textos de imagens de livros e provas.
- **Mais idiomas e vozes.** O NLLB já cobre 200 idiomas, e o MMS mais de 1.100. Expandir a interface seria simples. Outras possibilidades:
  - incluir **Libras**, via avatares ou vídeos;
  - clonar vozes de professores, com consentimento, para narrações personalizadas.
- **Recursos multimodais.**
  - Processar PDFs e apresentações inteiras, gerando automaticamente versões acessíveis (texto alternativo, áudio, resumo).
  - Gerar audiodescrição de vídeos.
  - Criar exercícios a partir de imagens.
- **Bases de conhecimento.**
  - Ingestão de PDFs, Google Drive e páginas web.
  - Bancos vetoriais escaláveis (pgvector, Qdrant) e *re-ranking*.
  - Controle de acesso por escola/turma.
  - Avaliação contínua da qualidade das respostas.
- **Integrações.**
  - Ambientes virtuais de aprendizagem (Moodle, Google Classroom) e sistemas acadêmicos via API.
  - Plugins para editores de texto.
  - Autenticação institucional (SSO).
- **Infraestrutura e negócio.**
  - Oferta em dois modelos: **SaaS** (com GPU na nuvem, para respostas em segundos) e **on-premise** (Docker, para redes de ensino que exigem que os dados não saiam da instituição).
  - Monitoramento, filas assíncronas para tarefas longas (Bark), autoescalonamento.
  - Planos por número de estudantes, como já descritos na base de conhecimento do protótipo.

Assim, a mesma arquitetura modular (frontend leve, gateway Node e microsserviços de IA especializados) pode crescer de um protótipo acadêmico para uma plataforma de **acessibilidade educacional com IA**, sem depender de serviços pagos e respeitando a privacidade dos estudantes.

---

### Referências

- Hugging Face. *Transformers.js*. <https://huggingface.co/docs/transformers.js>
- Hugging Face. *Transformers*. <https://huggingface.co/docs/transformers>
- Suno. *Bark*. <https://huggingface.co/suno/bark-small>
- NLLB Team et al. *No Language Left Behind: Scaling Human-Centered Machine Translation*, 2022.
- Pratap, V. et al. *Scaling Speech Technology to 1,000+ Languages (MMS)*, 2023.
- Lewis, P. et al. *Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks*, 2020.
- Reimers, N.; Gurevych, I. *Sentence-BERT*, 2019.
- Qwen Team. *Qwen2.5 Technical Report*, 2024.
- Documentações oficiais: React, Node.js, Flask, Docker.
- Brasil. Lei nº 13.146/2015 (LBI) e Lei nº 13.709/2018 (LGPD).
