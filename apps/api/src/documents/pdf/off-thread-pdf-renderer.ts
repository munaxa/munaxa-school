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

/** A render that takes longer than this is abandoned and its worker stopped. */
const RENDER_TIMEOUT_MS = 30_000;

/** Heap cap for the worker, so one huge document cannot take the whole task's memory. */
const WORKER_HEAP_MB = 192;

interface Job {
  worker: Worker;
  resolve: (rendered: RenderedPdf) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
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
 * Each job belongs to the worker it was sent to, so a stopping or failed worker only fails its own.
 */
@Injectable()
export class OffThreadPdfRenderer implements OnModuleDestroy {
  private readonly logger = new Logger(OffThreadPdfRenderer.name);
  private worker: Worker | null = null;
  private readonly jobs = new Map<number, Job>();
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
      const timer = setTimeout(() => {
        this.logger.error(
          `PDF render ${id} took over ${RENDER_TIMEOUT_MS} ms; stopping its worker`,
        );
        this.failWorker(worker, new Error('PDF render timed out'));
      }, RENDER_TIMEOUT_MS);
      timer.unref();
      this.jobs.set(id, { worker, resolve, reject, timer });
      worker.postMessage({ id, layout, branding });
    });
  }

  onModuleDestroy(): Promise<void> {
    return this.stopIdle();
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(WORKER_FILE, {
      resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB },
    });
    worker.on('message', (reply: WorkerReply) => this.settle(reply));
    worker.on('error', (err) => this.failWorker(worker, err));
    worker.on('exit', (code) => this.failWorker(worker, new Error(`PDF worker stopped (${code})`)));
    // An idle worker must not keep the process alive.
    worker.unref();
    this.worker = worker;
    return worker;
  }

  private settle(reply: WorkerReply): void {
    const job = this.jobs.get(reply.id);
    if (!job) return;
    this.jobs.delete(reply.id);
    clearTimeout(job.timer);
    if (reply.ok && reply.buffer) {
      const buffer = Buffer.from(
        reply.buffer.buffer,
        reply.buffer.byteOffset,
        reply.buffer.byteLength,
      );
      job.resolve({ buffer, checksum: reply.checksum ?? '', byteSize: reply.byteSize ?? 0 });
    } else {
      // The worker's stack goes to the log only; callers get a short message.
      this.logger.error(`PDF render ${reply.id} failed in the worker: ${reply.error ?? 'unknown'}`);
      job.reject(new Error('PDF render failed'));
    }
    if (this.worker && this.jobsOf(this.worker) === 0) this.armIdle();
  }

  /** Fail only this worker's jobs, and stop it. Jobs on a newer worker are untouched. */
  private failWorker(worker: Worker, err: Error): void {
    if (this.worker === worker) this.worker = null;
    for (const [id, job] of this.jobs) {
      if (job.worker !== worker) continue;
      clearTimeout(job.timer);
      this.jobs.delete(id);
      job.reject(err);
    }
    void worker.terminate().catch(() => undefined);
  }

  private jobsOf(worker: Worker): number {
    let n = 0;
    for (const job of this.jobs.values()) if (job.worker === worker) n++;
    return n;
  }

  private armIdle(): void {
    this.clearIdle();
    this.idleTimer = setTimeout(() => void this.stopIdle(), IDLE_MS);
    this.idleTimer.unref();
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  /** Stop the current worker if it has no jobs. Its exit then finds nothing of its own to fail. */
  private async stopIdle(): Promise<void> {
    this.clearIdle();
    const worker = this.worker;
    if (!worker || this.jobsOf(worker) > 0) return;
    this.worker = null;
    await worker.terminate();
  }
}
