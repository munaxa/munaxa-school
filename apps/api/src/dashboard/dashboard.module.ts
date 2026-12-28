import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardRepository } from './dashboard.repository';
import { TodayRepository } from './today.repository';

@Module({ controllers: [DashboardController], providers: [DashboardRepository, TodayRepository] })
export class DashboardModule {}
