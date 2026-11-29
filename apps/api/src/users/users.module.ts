import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UsersController } from './users.controller';
import { UsersRepository } from './users.repository';
import { AppAccessRepository } from './app-access.repository';

@Module({
  imports: [AuthModule],
  controllers: [UsersController],
  providers: [UsersRepository, AppAccessRepository],
})
export class UsersModule {}
