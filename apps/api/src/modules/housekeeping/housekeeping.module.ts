import { AuthModule } from '../auth/auth.module';
import { Module } from '@nestjs/common';
import { HousekeepingController } from './housekeeping.controller';
import { TurnoverReconciliationService } from './turnover-reconciliation.service';
import { HousekeepingService } from './housekeeping.service';
import { RoomModule } from '../room/room.module';
import { WebhookModule } from '../webhook/webhook.module';

@Module({
  imports: [AuthModule, RoomModule, WebhookModule],
  controllers: [HousekeepingController],
  providers: [HousekeepingService, TurnoverReconciliationService],
  exports: [HousekeepingService],
})
export class HousekeepingModule {}
