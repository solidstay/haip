import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';

export class InspectionSettingsDto {
  @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: 1440 })
  @ValidateIf((_object, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(1440)
  delayMinutes!: number | null;
}
