import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DeletionWorker } from './deletion.worker';
import { OnboardingWorker } from './onboarding.worker';

/**
 * Munaxa Control's "New school", carried out by this deployment (onboarding.worker.ts), and the
 * deletion of a cancelled school's data 90 days later (deletion.worker.ts).
 */
@Module({
  imports: [AuthModule],
  providers: [OnboardingWorker, DeletionWorker],
  exports: [OnboardingWorker, DeletionWorker],
})
export class OnboardingModule {}
