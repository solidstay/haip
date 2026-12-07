import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsUUID, Matches, Max, Min, ValidateNested } from 'class-validator';

export class CalendarNightDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  date!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(9999999999.99)
  price!: number;

  @IsInt() @Min(1) @Max(365)
  minStay!: number;

  @IsBoolean()
  closedToArrival!: boolean;

  @IsBoolean()
  closedToDeparture!: boolean;
}

export class ImportCalendarDto {
  @IsUUID()
  roomTypeId!: string;

  @Matches(/^[A-Za-z0-9._:-]{1,160}$/)
  source!: string;

  @Matches(/^[A-Z]{3}$/)
  currency!: string;

  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d\d:\d\d)$/)
  refreshedAt!: string;

  @IsArray() @ArrayNotEmpty() @ArrayMaxSize(366)
  @ValidateNested({ each: true }) @Type(() => CalendarNightDto)
  nights!: CalendarNightDto[];

  @IsOptional() @IsBoolean()
  preview?: boolean;
}
