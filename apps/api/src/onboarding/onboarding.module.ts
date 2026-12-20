import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OnboardingWorker } from './onboarding.worker';

/**
 * Munaxa Control's "New school", carried out by this deployment (onboarding.worker.ts). The
 * deletion of a cancelled school's data 90 days later is not here: it runs only in its own task
 * (deletion.module.ts, security review 20 Dec, M-2).
 */
@Module({
  imports: [AuthModule],
  providers: [OnboardingWorker],
  exports: [OnboardingWorker],
})
export class OnboardingModule {}
