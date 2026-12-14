import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UsersController } from './users.controller';
import { SignInRuleController } from './sign-in-rule.controller';
import { SignInRuleRepository } from './sign-in-rule.repository';
import { UsersRepository } from './users.repository';
import { AppAccessRepository } from './app-access.repository';
import { StaffWithoutEmailRepository } from './without-email.repository';

@Module({
  imports: [AuthModule],
  controllers: [UsersController, SignInRuleController],
  providers: [
    UsersRepository,
    AppAccessRepository,
    StaffWithoutEmailRepository,
    SignInRuleRepository,
  ],
})
export class UsersModule {}
