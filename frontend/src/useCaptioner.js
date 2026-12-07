// Hook React que encapsula o Web Worker de legendas.
import { useEffect, useRef, useState, useCallback } from 'react';

export function useCaptioner() {
  const workerRef = useRef(null);
  const pending = useRef(new Map());
  const [progress, setProgress] = useState({}); // arquivo -> % baixado
  const [modelReady, setModelReady] = useState(false);

  useEffect(() => {
    const worker = new Worker(new URL('./captionWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        const p = data.data;
        if (p.status === 'progress' && p.file) {
          setProgress((prev) => ({ ...prev, [p.file]: Math.round(p.progress || 0) }));
        }
      } else if (data.type === 'ready') {
        setModelReady(true);
        setProgress({});
      } else if (data.type === 'result' || data.type === 'error') {
        const handlers = pending.current.get(data.id);
        if (!handlers) return;
        pending.current.delete(data.id);
        data.type === 'result' ? handlers.resolve(data) : handlers.reject(new Error(data.error));
      }
    };
    workerRef.current = worker;
    return () => worker.terminate();
  }, []);

  const caption = useCallback((image, device = 'wasm') => {
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      pending.current.set(id, { resolve, reject });
      workerRef.current.postMessage({ id, image, device });
    });
  }, []);

  return { caption, progress, modelReady };
}
