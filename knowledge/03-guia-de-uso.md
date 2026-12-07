# Guia de uso do Multimodal AI Studio

## Como gerar a descrição de uma imagem

Na aba Estúdio, clique em "Escolher imagem" ou arraste um arquivo JPG, PNG ou WEBP de até 10 MB. A legenda é gerada automaticamente no próprio navegador pelo modelo ViT-GPT2, sem enviar a imagem para nenhum servidor. Na primeira vez, o navegador baixa o modelo (cerca de 250 MB), o que pode levar alguns minutos; depois ele fica salvo no cache do navegador.

## Como traduzir o texto

Depois de gerada a legenda (em inglês), escolha o idioma de destino e clique em "Traduzir". A tradução é feita pelo servidor Node.js com o modelo NLLB-200. Também é possível digitar ou colar qualquer texto no campo de tradução. O texto traduzido pode ser editado manualmente antes de gerar o áudio.

## Como gerar o áudio

Escolha o motor de voz e clique em "Gerar áudio". O motor Rápido (MMS-TTS) gera a narração em poucos segundos. O motor Expressivo (Bark) produz uma voz mais natural, com entonação, mas pode levar de 1 a 5 minutos em computadores sem placa de vídeo (GPU). O áudio pode ser ouvido na própria página ou baixado em formato WAV.

## Como usar o assistente da base de conhecimento

Na aba Base de Conhecimento, digite uma pergunta em linguagem natural, por exemplo "Quanto custa o plano para escolas públicas?". O assistente busca os trechos mais relevantes dos documentos cadastrados e gera uma resposta citando as fontes. As respostas também podem ser narradas em áudio.

## Como adicionar documentos à base

Coloque arquivos Markdown (.md) ou texto (.txt) na pasta knowledge do projeto e clique em "Reindexar base". Apenas os arquivos novos ou modificados são processados novamente.
