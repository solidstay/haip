import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, ArrayMaxSize, ArrayUnique, IsBoolean, IsUUID, ValidateNested } from 'class-validator';
class ExpectedListingVisibility {
  @ApiProperty() @IsUUID() id!: string;
  @ApiProperty() @IsBoolean() showOnWebsite!: boolean;
}
export class BulkWebsiteVisibilityDto {
  @ApiProperty() @IsBoolean() showOnWebsite!: boolean;
  @ApiProperty({ type: [ExpectedListingVisibility] })
  @IsArray() @ArrayMaxSize(10000) @ArrayUnique((item: ExpectedListingVisibility) => item?.id)
  @ValidateNested({ each: true }) @Type(() => ExpectedListingVisibility)
  expectedListings!: ExpectedListingVisibility[];
}
