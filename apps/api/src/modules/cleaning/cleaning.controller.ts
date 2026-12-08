import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsString, ArrayMaxSize, Length, Matches } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { CleaningService } from './cleaning.service';

class WorkerChecklistDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsBoolean({ each: true })
  checked!: boolean[];
}

class FoundItemDto {
  @IsString()
  @Length(1, 200)
  @Matches(/\S/)
  description!: string;

  @IsString()
  @Length(1, 250)
  @Matches(/\S/)
  storageLocation!: string;
}

class WorkerIssueDto {
  @IsString()
  @Length(1, 500)
  @Matches(/\S/)
  description!: string;
}

@ApiTags('cleaning')
@Controller('cleaning')
export class CleaningController {
  constructor(private readonly cleaning: CleaningService) {}

  @Get()
  @ApiOperation({ summary: 'Get the signed-in worker’s property access, jobs and reported items' })
  work(@CurrentUser() user?: AuthUser) {
    return this.cleaning.work(user);
  }

  @Patch('tasks/:id/vacant')
  @ApiOperation({ summary: 'Confirm vacancy for your assigned external turnover' })
  vacant(@Param('id', ParseUUIDPipe) id: string, @Query('propertyId', ParseUUIDPipe) propertyId: string, @CurrentUser() user?: AuthUser) {
    return this.cleaning.vacant(user, propertyId, id);
  }

  @Patch('tasks/:id/start')
  @ApiOperation({ summary: 'Start your assigned cleaning task' })
  start(@Param('id', ParseUUIDPipe) id: string, @Query('propertyId', ParseUUIDPipe) propertyId: string, @CurrentUser() user?: AuthUser) {
    return this.cleaning.start(user, propertyId, id);
  }

  @Patch('tasks/:id/checklist')
  @ApiOperation({ summary: 'Save the checklist on your assigned cleaning task' })
  checklist(@Param('id', ParseUUIDPipe) id: string, @Query('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: WorkerChecklistDto, @CurrentUser() user?: AuthUser,
  ) {
    return this.cleaning.checklist(user, propertyId, id, dto.checked, false);
  }

  @Patch('tasks/:id/complete')
  @ApiOperation({ summary: 'Complete your assigned cleaning task' })
  complete(@Param('id', ParseUUIDPipe) id: string, @Query('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: WorkerChecklistDto, @CurrentUser() user?: AuthUser,
  ) {
    return this.cleaning.checklist(user, propertyId, id, dto.checked, true);
  }

  @Post('tasks/:id/found-items')
  @ApiOperation({ summary: 'Log an item found while working on an assigned job' })
  found(@Param('id', ParseUUIDPipe) id: string, @Query('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: FoundItemDto, @CurrentUser() user?: AuthUser,
  ) {
    return this.cleaning.found(user, propertyId, id, dto);
  }

  @Post('tasks/:id/issues')
  @ApiOperation({ summary: 'Report a unit issue on an assigned job' })
  report(@Param('id', ParseUUIDPipe) id: string, @Query('propertyId', ParseUUIDPipe) propertyId: string,
    @Body() dto: WorkerIssueDto, @CurrentUser() user?: AuthUser,
  ) {
    return this.cleaning.report(user, propertyId, id, dto.description);
  }
}
