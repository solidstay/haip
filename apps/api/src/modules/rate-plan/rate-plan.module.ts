import { Module } from '@nestjs/common';
import { RatePlanController } from './rate-plan.controller';
import { RatePlanService } from './rate-plan.service';
import { WebhookModule } from '../webhook/webhook.module';

import { ImportCalendarService } from './import-calendar.service';

@Module({
  imports: [WebhookModule],
  controllers: [RatePlanController],
  providers: [RatePlanService, ImportCalendarService],
  exports: [RatePlanService],
})
export class RatePlanModule {}
