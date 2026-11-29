import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OnboardingWorker } from './onboarding.worker';

/** Munaxa Control's "New school", carried out by this deployment (onboarding.worker.ts). */
@Module({ imports: [AuthModule], providers: [OnboardingWorker], exports: [OnboardingWorker] })
export class OnboardingModule {}
