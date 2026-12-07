// Reindexa toda a base de conhecimento: npm run reindex
import { buildIndex } from './rag.js';

const result = await buildIndex({ force: true });
console.log('Reindexação concluída:', result);
