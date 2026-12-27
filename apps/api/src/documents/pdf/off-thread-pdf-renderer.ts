import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { BrandingContext, DocumentLayout } from './document-layout';
import { PdfRenderer, type RenderedPdf } from './pdf-renderer';

/** The compiled worker sits next to this file in dist. Under ts-jest there is none. */
const WORKER_FILE = join(__dirname, 'pdf-render.worker.js');

/** Stop an idle worker after this long, so it holds no memory between documents. */
const IDLE_MS = 60_000;

interface Pending {
  resolve: (rendered: RenderedPdf) => void;
  reject: (err: Error) => void;
}

interface WorkerReply {
  id: number;
  ok: boolean;
  buffer?: Uint8Array;
  checksum?: string;
  byteSize?: number;
  error?: string;
}

/**
 * Renders PDFs on a worker thread. pdfkit's layout and font work is synchronous and, on the small
 * API task, blocked the event loop for over a second per document. A registration agreement is
 * rendered in the background right after a family is registered, so a second registration started
 * meanwhile had its database transaction stalled past the 5-second limit (Prisma P2028). Rendering
 * off the main thread keeps requests and transactions moving while a document is produced.
 *
 * Same contract as {@link PdfRenderer}. Renders in-process when the compiled worker is absent
 * (unit tests run TypeScript directly) and falls back to in-process if the worker cannot start.
 */
@Injectable()
export class OffThreadPdfRenderer implements OnModuleDestroy {
  private readonly logger = new Logger(OffThreadPdfRenderer.name);
  private worker: Worker | null = null;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly useWorker: boolean;

  constructor(private readonly inProcess: PdfRenderer) {
    this.useWorker = existsSync(WORKER_FILE) && process.env.PDF_RENDER_IN_PROCESS !== '1';
  }

  render(layout: DocumentLayout, branding: BrandingContext): Promise<RenderedPdf> {
    if (!this.useWorker) return this.inProcess.render(layout, branding);
    let worker: Worker;
    try {
      worker = this.ensureWorker();
    } catch (err) {
      this.logger.error(`PDF worker did not start, rendering in-process: ${String(err)}`);
      return this.inProcess.render(layout, branding);
    }
    this.clearIdle();
    const id = this.nextId++;
    return new Promise<RenderedPdf>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, layout, branding });
    });
  }

  onModuleDestroy(): Promise<void> {
    return this.stop();
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(WORKER_FILE);
    worker.on('message', (reply: WorkerReply) => this.settle(reply));
    worker.on('error', (err) => this.failAll(worker, err));
    worker.on('exit', (code) => {
      if (this.pending.size > 0) {
        this.failAll(worker, new Error(`PDF worker stopped (exit code ${code})`));
      } else if (this.worker === worker) {
        this.worker = null;
      }
    });
    // An idle worker must not keep the process alive.
    worker.unref();
    this.worker = worker;
    return worker;
  }

  private settle(reply: WorkerReply): void {
    const job = this.pending.get(reply.id);
    if (!job) return;
    this.pending.delete(reply.id);
    if (reply.ok && reply.buffer) {
      const buffer = Buffer.from(
        reply.buffer.buffer,
        reply.buffer.byteOffset,
        reply.buffer.byteLength,
      );
      job.resolve({ buffer, checksum: reply.checksum ?? '', byteSize: reply.byteSize ?? 0 });
    } else {
      job.reject(new Error(reply.error ?? 'PDF render failed'));
    }
    if (this.pending.size === 0) this.armIdle();
  }

  private failAll(worker: Worker, err: Error): void {
    if (this.worker === worker) this.worker = null;
    for (const job of this.pending.values()) job.reject(err);
    this.pending.clear();
    this.clearIdle();
    void worker.terminate().catch(() => undefined);
  }

  private armIdle(): void {
    this.clearIdle();
    this.idleTimer = setTimeout(() => void this.stop(), IDLE_MS);
    this.idleTimer.unref();
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private async stop(): Promise<void> {
    this.clearIdle();
    const worker = this.worker;
    if (!worker || this.pending.size > 0) return;
    this.worker = null;
    await worker.terminate();
  }
}
