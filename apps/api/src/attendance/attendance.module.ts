import { Module } from '@nestjs/common';
import { SchedulingModule } from '../scheduling/scheduling.module';
import { CommunicationModule } from '../communication/communication.module';
import { StudentAttendanceController } from './students/student-attendance.controller';
import { StudentAttendanceService } from './students/student-attendance.service';
import { StudentAttendanceRepository } from './students/student-attendance.repository';
import { AbsenceAlertService } from './students/absence-alert.service';
import { AbsenceAlertWorker } from './students/absence-alert.worker';
import { TeacherAttendanceController } from './teachers/teacher-attendance.controller';
import { TeacherAttendanceService } from './teachers/teacher-attendance.service';
import { TeacherAttendanceRepository } from './teachers/teacher-attendance.repository';
import { AttendanceSyncModule } from './sync/attendance-sync.module';
import { TeacherAvailabilityController } from './availability/teacher-availability.controller';
import { TeacherAvailabilityService } from './availability/teacher-availability.service';
import { TeacherAvailabilityRepository } from './availability/teacher-availability.repository';

/**
 * Attendance: idempotent student marking (manual + QR, the offline-sync target), teacher
 * attendance, the section dashboard summary, student history (parent/student view), and the
 * absence alert that tells parents when their child is marked absent today (after a short wait,
 * held for the office when the driver had the child on the bus, corrected when it was wrong).
 */
@Module({
  imports: [SchedulingModule, AttendanceSyncModule, CommunicationModule],
  controllers: [
    StudentAttendanceController,
    TeacherAttendanceController,
    TeacherAvailabilityController,
  ],
  providers: [
    StudentAttendanceService,
    StudentAttendanceRepository,
    AbsenceAlertService,
    AbsenceAlertWorker,
    TeacherAttendanceService,
    TeacherAttendanceRepository,
    TeacherAvailabilityService,
    TeacherAvailabilityRepository,
  ],
  exports: [TeacherAvailabilityService],
})
export class AttendanceModule {}
