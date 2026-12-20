import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { IdentitySignInService } from '../auth/identity-sign-in/identity-sign-in.service';
import { validateEnv } from '../config/env.validation';
import { PrismaModule } from '../prisma/prisma.module';
import { DeletionWorker } from './deletion.worker';

/**
 * The deletion task's whole application (`node dist/deletion.js`): configuration, the database,
 * the Identity client and the deletion worker, nothing that serves a request. One copy, with its
 * own storage rights to erase every version of a school's files; the API holds none of them and
 * never runs the worker (security review 20 Dec, M-2, I-2).
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    PrismaModule,
  ],
  providers: [IdentitySignInService, DeletionWorker],
})
export class DeletionModule {}
