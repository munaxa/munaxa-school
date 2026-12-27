import 'reflect-metadata';
import { parentPort } from 'node:worker_threads';
import type { BrandingContext, DocumentLayout } from './document-layout';
import { PdfRenderer } from './pdf-renderer';

/**
 * Worker-thread entry for {@link OffThreadPdfRenderer}. pdfkit lays out, shapes (fontkit) and
 * subsets fonts synchronously, which held the API's event loop for over a second per document on a
 * small task, long enough to push a concurrent database transaction past its timeout. Here it runs
 * on its own thread instead.
 */
interface RenderRequest {
  id: number;
  layout: DocumentLayout;
  branding: BrandingContext;
}

/** A Buffer crosses the thread boundary as a plain Uint8Array; pdfkit wants a Buffer for images. */
const asBuffer = (bytes: Uint8Array | undefined): Buffer | undefined =>
  bytes === undefined || Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);

const withBuffers = (b: BrandingContext): BrandingContext => ({
  ...b,
  logo: asBuffer(b.logo),
  stamp: asBuffer(b.stamp),
  signature: asBuffer(b.signature),
});

const renderer = new PdfRenderer();
const port = parentPort;
if (!port) throw new Error('pdf-render.worker must run as a worker thread');

port.on('message', (req: RenderRequest) => {
  const branding = withBuffers(req.branding);
  renderer.render(req.layout, branding).then(
    (rendered) =>
      port.postMessage({
        id: req.id,
        ok: true,
        buffer: rendered.buffer,
        checksum: rendered.checksum,
        byteSize: rendered.byteSize,
      }),
    (err: unknown) =>
      port.postMessage({
        id: req.id,
        ok: false,
        error: err instanceof Error ? (err.stack ?? err.message) : String(err),
      }),
  );
});
