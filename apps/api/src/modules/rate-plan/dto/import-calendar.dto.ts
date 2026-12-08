import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsUUID, IsUrl, IsString, MaxLength, Matches, Max, Min, ValidateNested } from 'class-validator';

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

  @IsOptional() @IsString() @MaxLength(100)
  providerName?: string;

  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true, disallow_auth: true }) @MaxLength(2048)
  providerUrl?: string;

  @IsOptional() @IsString() @MaxLength(300)
  listingName?: string;

  @IsOptional() @IsInt() @Min(1) @Max(10080)
  intervalMinutes?: number;

  @IsOptional() @IsBoolean()
  preview?: boolean;
}

export class ReplaceImportedCalendarDto extends ImportCalendarDto {
  @Matches(/^[A-Za-z0-9._:-]{1,160}$/)
  expectedSource!: string;
}

export class ImportedCalendarAlertDto {
  @IsUUID()
  episodeId!: string;
}
