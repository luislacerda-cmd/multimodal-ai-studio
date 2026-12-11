# Roteiro do vídeo pitch (até 4 minutos)

**Antes de gravar:**
- Deixe todos os serviços rodando: `docker compose up` ou os três terminais.
- Abra a aplicação uma vez para os modelos já estarem carregados.
- Gere um áudio Bark antes: ele fica em cache e toca na hora.
- Tenha em mãos uma imagem com cena clara, por exemplo pessoas, animal ou sala de aula, sem rostos de alunos reais.

| Tempo | Tela | Fala (sugestão) |
|---|---|---|
| **0:00–0:25** · Problema | Você na câmera ou slide de título | "Professores precisam deixar materiais acessíveis: descrever imagens para alunos com deficiência visual, traduzir para estudantes estrangeiros e oferecer versões em áudio. Hoje isso exige várias ferramentas pagas, que mandam dados dos alunos para fora da escola. Por isso criei o Multimodal AI Studio." |
| **0:25–0:50** · Proposta | Tela inicial da aplicação | "É uma plataforma que transforma uma imagem em descrição, tradução e áudio, e ainda responde dúvidas a partir de uma base de conhecimento própria. Tudo com modelos públicos do Hugging Face, rodando localmente, sem GPU." |
| **0:50–1:30** · Arquitetura e modelos | Diagrama do README | "São três serviços. O React roda no navegador e gera a legenda com o ViT-GPT2 via Transformers.js, dentro de um Web Worker. A imagem nem sai do computador. O Node.js é o gateway da API: traduz com o NLLB-200 da Meta e faz o RAG. O Python com Flask sintetiza a voz com o Bark ou com o MMS-TTS, que é bem mais rápido em CPU." |
| **1:30–2:30** · Demonstração | Aba Estúdio | Arraste a imagem e mostre a legenda aparecendo: "A legenda foi gerada aqui no navegador." A tradução aparece automaticamente: "Agora o Node traduziu para português." Clique em **Gerar áudio** (MMS) e deixe tocar. Toque também o áudio do Bark (já em cache): "Este é o Bark, mais expressivo." Mostre os tempos exibidos embaixo de cada etapa. |
| **2:30–3:15** · RAG | Aba Base de conhecimento | **1.** Clique na sugestão "Quanto tempo dura o teste gratuito?" (a resposta leva ~10 s em CPU). **2.** Clique em **"▸ 2 fonte(s)"**, logo abaixo da resposta, para abrir os trechos usados: "Aqui dá para ver como o RAG funciona. A pergunta virou um vetor de embeddings e foi comparada com todos os trechos da base no SQLite. Os mais parecidos, com a pontuação de relevância, foram enviados ao Qwen, que respondeu só com base neles. Por isso dá para conferir a fonte." **3.** Clique em **Ouvir resposta**. **4.** Digite "Qual é a capital da Austrália?" e clique em **Perguntar**: "Quando a informação não está na base, ele não inventa." |
| **3:15–3:45** · Diferenciais técnicos | Terminal com `docker compose ps` e a barra de status | "Os modelos são quantizados em 8 e 4 bits, carregados uma vez só, com filas de inferência e cache de traduções e áudios. Tudo sobe com um único `docker compose up`." |
| **3:45–4:00** · Fechamento | Você na câmera | "Com modelos abertos e boa arquitetura, dá para entregar acessibilidade com IA, com privacidade e sem custo por uso. Obrigado!" |

**Dicas de gravação:**
- Use o OBS Studio ou o Loom.
- Aumente o zoom do navegador para 125%.
- Publique como **não listado** no YouTube e cole o link no README.
