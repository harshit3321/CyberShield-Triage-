const supported = new Set(['image/png', 'image/jpeg', 'image/webp']);
const maxBytes = 8 * 1024 * 1024;
const maxSide = 2600;

async function prepareImage(file) {
  if (!supported.has(file.type) || !file.size || file.size > maxBytes) {
    throw new Error('Choose a PNG, JPEG or WebP screenshot up to 8 MB.');
  }
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not read text from the screenshot.');
    return blob;
  } finally {
    image.close();
  }
}

export async function readScreenshot(file, progress, signal) {
  signal?.throwIfAborted();
  const image = await prepareImage(file);
  signal?.throwIfAborted();
  const { default: { createWorker } } = await import('/ocr/tesseract.esm.min.js');
  return recognizeScreenshot(image, createWorker, progress, signal);
}

export async function recognizeScreenshot(image, createWorker, progress, signal) {
  signal?.throwIfAborted();
  let worker;
  let timer;
  let stopped = false;
  let abort;
  const work = async () => {
    const created = await createWorker(['eng', 'hin'], 1, {
      workerPath: '/ocr/worker.min.js',
      corePath: '/ocr/tesseract-core-lstm.wasm.js',
      langPath: '/ocr',
      workerBlobURL: false,
      cacheMethod: 'none',
      logger: event => {
        if (!stopped && event.status === 'recognizing text') progress(Math.round(event.progress * 100));
      },
    });
    if (stopped) {
      await created.terminate();
      return '';
    }
    worker = created;
    const { data } = await worker.recognize(image);
    return data.text.trim();
  };
  try {
    return await Promise.race([
      work(),
      new Promise((_, reject) => {
        abort = () => reject(signal.reason);
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) abort();
        timer = setTimeout(() => reject(new Error('Screenshot reading timed out. Try a clearer crop or paste the message.')), 45_000);
      }),
    ]);
  } finally {
    stopped = true;
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    if (worker) await worker.terminate();
  }
}
