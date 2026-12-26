import { Module } from '@nestjs/common';
import { HomeworkController } from './homework/homework.controller';
import { HomeworkService } from './homework/homework.service';
import { HomeworkRepository } from './homework/homework.repository';
import { BehaviorController } from './behavior/behavior.controller';
import { BehaviorService } from './behavior/behavior.service';
import { BehaviorRepository } from './behavior/behavior.repository';
import { GradeController } from './grades/grade.controller';
import { GradeService } from './grades/grade.service';
import { GradeRepository } from './grades/grade.repository';
import { CommunicationModule } from '../communication/communication.module';
import { ClassDaysController, ExamSchedulesController } from './class-news/class-news.controller';
import { ClassNewsService } from './class-news/class-news.service';
import { ClassNewsRepository } from './class-news/class-news.repository';

/**
 * Academics: Homework (+ S3 attachments), Behavior logs, and the Grade import engine
 * (+ CSV) with grade reports for the parent/student academic views, and the office's daily class
 * summaries and exam schedules.
 */
@Module({
  imports: [CommunicationModule],
  controllers: [
    HomeworkController,
    BehaviorController,
    GradeController,
    ClassDaysController,
    ExamSchedulesController,
  ],
  providers: [
    HomeworkService,
    HomeworkRepository,
    BehaviorService,
    BehaviorRepository,
    GradeService,
    GradeRepository,
    ClassNewsService,
    ClassNewsRepository,
  ],
})
export class AcademicsModule {}
