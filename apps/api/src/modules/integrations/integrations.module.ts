import { PricingConnectionController } from './pricing-connection.controller';
import { AuthModule } from '../auth/auth.module';
import { Module } from '@nestjs/common';
import { IntegrationsCatalogController } from './integrations.controller';
import { PropertyIntegrationsController } from './property-integrations.controller';
import { IntegrationsService } from './integrations.service';

@Module({
  imports: [AuthModule],
  controllers: [PricingConnectionController, IntegrationsCatalogController, PropertyIntegrationsController],
  providers: [IntegrationsService],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
