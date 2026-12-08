import { IsDateString, IsIn, IsOptional, IsUUID, Matches } from 'class-validator';

export class UpdateTurnoverDto {
  @IsDateString({ strict: true })
  serviceDate!: string;

  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  readyBy?: string;
}

export class ScheduleTurnoverDto extends UpdateTurnoverDto {
  @IsUUID()
  roomId!: string;

  @IsIn(['booking.com', 'airbnb', 'other'])
  source!: string;
}
