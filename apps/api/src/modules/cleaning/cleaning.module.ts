import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { HousekeepingModule } from '../housekeeping/housekeeping.module';
import { LostAndFoundModule } from '../lost-and-found/lost-and-found.module';
import { ServiceRequestsModule } from '../service-requests/service-requests.module';
import { WebhookModule } from '../webhook/webhook.module';
import { CleaningController } from './cleaning.controller';
import { CleaningService } from './cleaning.service';

@Module({
  imports: [AuthModule, HousekeepingModule, LostAndFoundModule, ServiceRequestsModule, WebhookModule],
  controllers: [CleaningController],
  providers: [CleaningService],
})
export class CleaningModule {}
