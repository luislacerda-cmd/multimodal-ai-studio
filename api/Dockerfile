FROM node:24-slim

ENV NODE_ENV=production \
    PORT=3001 \
    HF_CACHE_DIR=/models \
    KNOWLEDGE_DIR=/knowledge \
    DB_PATH=/data/knowledge.db

WORKDIR /app

# Dependências primeiro: camada reaproveitada enquanto package*.json não mudar
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD node -e "fetch('http://localhost:3001/api/languages').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
