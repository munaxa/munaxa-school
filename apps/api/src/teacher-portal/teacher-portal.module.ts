import { Module } from '@nestjs/common';
import { SchedulingModule } from '../scheduling/scheduling.module';
import { CommunicationModule } from '../communication/communication.module';
import { AcademicsModule } from '../academics/academics.module';
import { TeacherPortalController } from './teacher-portal.controller';
import { TeacherPortalRepository } from './teacher-portal.repository';
import { TeacherPortalService } from './teacher-portal.service';
import { ClassroomController } from './classroom/classroom.controller';
import { ClassroomRepository } from './classroom/classroom.repository';
import { ClassroomService } from './classroom/classroom.service';

/**
 * Teacher App (H-6): my classes, my timetable, homework, grade entry, class messages, class
 * pages (overview) and lesson plans, all
 * limited to the signed-in teacher's own classes. The scope rule itself lives in the global
 * TeacherScopeModule so the shared endpoints apply it too.
 */
@Module({
  imports: [SchedulingModule, CommunicationModule, AcademicsModule],
  controllers: [TeacherPortalController, ClassroomController],
  providers: [TeacherPortalService, TeacherPortalRepository, ClassroomService, ClassroomRepository],
})
export class TeacherPortalModule {}
