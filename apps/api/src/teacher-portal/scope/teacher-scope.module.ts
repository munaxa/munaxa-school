import { Global, Module } from '@nestjs/common';
import { TeacherScopeService } from './teacher-scope.service';

/**
 * Global so the shared attendance, academics, people and structure modules can apply the same
 * "teachers act on their own classes only" rule without importing the teacher app module.
 */
@Global()
@Module({
  providers: [TeacherScopeService],
  exports: [TeacherScopeService],
})
export class TeacherScopeModule {}
