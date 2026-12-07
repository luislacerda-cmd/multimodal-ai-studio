// Web Worker: geração de legendas 100% no navegador com Transformers.js.
// Rodar em um Worker mantém a interface responsiva enquanto o modelo é baixado e executado.
import { pipeline, RawImage, env } from '@huggingface/transformers';

env.allowLocalModels = false; // baixa do Hugging Face Hub e guarda no Cache Storage do navegador

const MODEL = 'Xenova/vit-gpt2-image-captioning';
let captioner = null;
let currentDevice = null;

async function getCaptioner(device) {
  if (captioner && currentDevice === device) return captioner;
  currentDevice = device;
  captioner = pipeline('image-to-text', MODEL, {
    device, // 'wasm' (CPU, padrão) ou 'webgpu' (placa de vídeo integrada, se disponível)
    dtype: device === 'webgpu' ? 'fp32' : 'q8', // q8 = pesos quantizados: ~4x menor e mais rápido em CPU
    progress_callback: (p) => self.postMessage({ type: 'progress', data: p }),
  });
  try {
    return await captioner;
  } catch (err) {
    captioner = null;
    throw err;
  }
}

self.onmessage = async ({ data }) => {
  const { id, image, device = 'wasm' } = data;
  try {
    const t0 = performance.now();
    const model = await getCaptioner(device);
    const loadMs = performance.now() - t0;
    self.postMessage({ type: 'ready', device });

    const t1 = performance.now();
    const img = await RawImage.fromBlob(image);
    const output = await model(img, { max_new_tokens: 40, num_beams: 1 });
    const caption = output[0].generated_text.trim();
    self.postMessage({
      type: 'result',
      id,
      caption,
      model: MODEL,
      device,
      loadMs: Math.round(loadMs),
      inferenceMs: Math.round(performance.now() - t1),
    });
  } catch (err) {
    self.postMessage({ type: 'error', id, error: err.message || String(err) });
  }
};
