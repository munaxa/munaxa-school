import { OffThreadPdfRenderer } from './off-thread-pdf-renderer';
import { PdfRenderer } from './pdf-renderer';
import type { BrandingContext, DocumentLayout } from './document-layout';

const branding: BrandingContext = { nameEn: 'Test Academy', addressLines: ['Amman, Jordan'] };
const layout: DocumentLayout = {
  title: 'Worker check',
  blocks: [{ kind: 'paragraph', text: 'Hello' }],
};

describe('OffThreadPdfRenderer', () => {
  it('renders in-process when there is no compiled worker (TypeScript under jest)', async () => {
    const inProcess = new PdfRenderer();
    const spy = jest.spyOn(inProcess, 'render');
    const renderer = new OffThreadPdfRenderer(inProcess);

    const rendered = await renderer.render(layout, branding);

    expect(spy).toHaveBeenCalledWith(layout, branding);
    expect(rendered.buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(rendered.byteSize).toBe(rendered.buffer.byteLength);
    await renderer.onModuleDestroy();
  });
});
