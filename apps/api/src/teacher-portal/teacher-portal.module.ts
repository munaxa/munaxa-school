import { Module } from '@nestjs/common';
import { SchedulingModule } from '../scheduling/scheduling.module';
import { CommunicationModule } from '../communication/communication.module';
import { TeacherPortalController } from './teacher-portal.controller';
import { TeacherPortalRepository } from './teacher-portal.repository';
import { TeacherPortalService } from './teacher-portal.service';

/**
 * Teacher App (H-6): my classes, my timetable, homework, grade entry and class messages, all
 * limited to the signed-in teacher's own classes. The scope rule itself lives in the global
 * TeacherScopeModule so the shared endpoints apply it too.
 */
@Module({
  imports: [SchedulingModule, CommunicationModule],
  controllers: [TeacherPortalController],
  providers: [TeacherPortalService, TeacherPortalRepository],
})
export class TeacherPortalModule {}
