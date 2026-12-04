import { Module } from '@nestjs/common';
import { IcalController, IcalExportController } from './ical.controller';
import { IcalService } from './ical.service';

@Module({
  controllers: [IcalController, IcalExportController],
  providers: [IcalService],
  exports: [IcalService],
})
export class IcalModule {}
