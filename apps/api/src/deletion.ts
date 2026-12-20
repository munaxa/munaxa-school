import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { DeletionModule } from './onboarding/deletion.module';

/**
 * The deletion task (20 Dec 2026): deletes cancelled cloud schools' data once Munaxa Control's 90
 * days run out. Its own process, one copy, never the API (security review 20 Dec, M-2):
 * `node dist/deletion.js` with `SCHOOL_DELETION=enabled`. It serves nothing and listens on no port;
 * it stops on SIGTERM.
 */
async function bootstrap(): Promise<void> {
  if (process.env.SCHOOL_DELETION !== 'enabled') {
    throw new Error('SCHOOL_DELETION is not enabled: this process has nothing to do.');
  }
  const context = await NestFactory.createApplicationContext(DeletionModule);
  context.enableShutdownHooks();
  new Logger('Deletion').log('School data deletion task started');
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(`Failed to start: ${String(error)}\n`);
  process.exitCode = 1;
});
