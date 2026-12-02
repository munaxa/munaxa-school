import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UsersController } from './users.controller';
import { UsersRepository } from './users.repository';
import { AppAccessRepository } from './app-access.repository';
import { StaffWithoutEmailRepository } from './without-email.repository';

@Module({
  imports: [AuthModule],
  controllers: [UsersController],
  providers: [UsersRepository, AppAccessRepository, StaffWithoutEmailRepository],
})
export class UsersModule {}
