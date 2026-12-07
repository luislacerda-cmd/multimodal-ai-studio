// Gerenciamento dos modelos Transformers.js no Node.js.
// - Carregamento preguiçoso (lazy) e único: cada modelo é carregado uma vez e reaproveitado.
// - Fila por modelo: inferências do mesmo modelo rodam em série, evitando picos de memória/CPU
//   quando várias requisições chegam ao mesmo tempo (importante em máquinas sem GPU).
import { pipeline, env } from '@huggingface/transformers';
import { config } from './config.js';

env.cacheDir = config.modelCacheDir;
env.allowLocalModels = true;

const pipelines = new Map(); // chave -> Promise<pipeline>
const status = new Map(); // chave -> { state, loadMs, error }

export function getPipeline(task, model, options = {}) {
  const key = `${task}::${model}`;
  if (!pipelines.has(key)) {
    const t0 = Date.now();
    status.set(key, { task, model, state: 'carregando' });
    console.log(`[modelo] carregando ${model} (${task})...`);
    const promise = pipeline(task, model, options)
      .then((p) => {
        const loadMs = Date.now() - t0;
        status.set(key, { task, model, state: 'pronto', loadMs });
        console.log(`[modelo] ${model} pronto em ${(loadMs / 1000).toFixed(1)}s`);
        return p;
      })
      .catch((err) => {
        pipelines.delete(key);
        status.set(key, { task, model, state: 'erro', error: err.message });
        console.error(`[modelo] falha ao carregar ${model}:`, err.message);
        throw err;
      });
    pipelines.set(key, promise);
  }
  return pipelines.get(key);
}

export function modelStatus() {
  return [...status.values()];
}

// Fila simples: garante que apenas uma tarefa por vez use o recurso.
export function createQueue() {
  let tail = Promise.resolve();
  return (fn) => {
    const run = tail.then(() => fn(), () => fn());
    tail = run.catch(() => {});
    return run;
  };
}

// Cache LRU pequeno para resultados repetidos (ex.: mesma tradução pedida duas vezes).
export class LruCache {
  constructor(max = 200) {
    this.max = max;
    this.map = new Map();
  }
  get(k) {
    if (!this.map.has(k)) return undefined;
    const v = this.map.get(k);
    this.map.delete(k);
    this.map.set(k, v);
    return v;
  }
  set(k, v) {
    this.map.delete(k);
    this.map.set(k, v);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
}
