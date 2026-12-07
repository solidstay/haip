import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class WebsiteVisibilityDto {
  @ApiProperty({ description: 'Publish this listing on the website and allow new direct bookings' })
  @IsBoolean()
  showOnWebsite!: boolean;

  @ApiProperty({ description: 'Previously read value, to prevent overwriting another staff change' })
  @IsBoolean()
  expectedShowOnWebsite!: boolean;
}
