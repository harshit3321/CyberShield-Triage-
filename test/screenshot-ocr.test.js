import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recognizeScreenshot } from '../public/screenshot-ocr.js';

test('canceling during OCR releases the worker, suppresses late progress, and allows retry', async () => {
  const { promise: started, resolve: start } = Promise.withResolvers();
  const { promise: result, resolve: finish } = Promise.withResolvers();
  const controller = new AbortController();
  const progress = [];
  let stops = 0;
  let report;
  const read = recognizeScreenshot('image', async (_languages, _mode, options) => {
    report = options.logger;
    return {
      recognize() { start(); return result; },
      async terminate() { stops++; },
    };
  }, percent => progress.push(percent), controller.signal);
  await started;
  report({ status: 'recognizing text', progress: 0.3 });
  controller.abort();
  await assert.rejects(read, { name: 'AbortError' });
  report({ status: 'recognizing text', progress: 1 });
  finish({ data: { text: 'stale OCR' } });
  assert.deepEqual(progress, [30]);
  assert.equal(stops, 1);

  const retry = await recognizeScreenshot('image', async () => ({
    async recognize() { return { data: { text: '  New message  ' } }; },
    async terminate() { stops++; },
  }), () => {});
  assert.equal(retry, 'New message');
  assert.equal(stops, 2);
});

test('an OCR worker that finishes loading after cancellation is closed without reading the screenshot', async () => {
  const { promise: loading, resolve: ready } = Promise.withResolvers();
  const { promise: closed, resolve: close } = Promise.withResolvers();
  const controller = new AbortController();
  let reads = 0;
  const read = recognizeScreenshot('image', () => loading, () => {}, controller.signal);
  controller.abort();
  await assert.rejects(read, { name: 'AbortError' });
  ready({ recognize() { reads++; }, async terminate() { close(); } });
  await closed;
  assert.equal(reads, 0);
});
