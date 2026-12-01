import { IsBoolean, IsInt, IsObject, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';

export class CreateDesignDto {
  @IsString()
  productId!: string;

  @IsOptional()
  @IsUUID()
  universeId?: string;

  @IsOptional()
  @IsUUID()
  storyId?: string;

  @IsOptional()
  @IsUUID()
  heroId?: string;

  @IsOptional()
  @IsUUID()
  characterId?: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsString()
  titleText?: string;

  @IsOptional()
  @IsString()
  subtitle?: string;

  @IsOptional()
  @IsString()
  message?: string;

  @IsOptional()
  @IsString()
  themeColor?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;

  /** Size, colour, placement… — the same keys and values the order uses. */
  @IsOptional()
  @IsObject()
  selectedVariants?: Record<string, string>;

  /** T-shirt: which character of the story to print (a name from the story's character sheets). */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  castName?: string;

  /** T-shirt: the name printed under the character (empty = no name). */
  @IsOptional()
  @IsString()
  @MaxLength(16)
  printName?: string;

  @IsOptional()
  @IsBoolean()
  showName?: boolean;

  /** School labels: Class / Section / Roll No. printed on the label (blank = a line to write on). */
  @IsOptional()
  @IsObject()
  labelFields?: { className?: string; section?: string; rollNo?: string };

  /** Posters: which of the story's pictures (its page number; 0 = the cover). */
  @IsOptional()
  @IsInt()
  @Min(0)
  pageNumber?: number;
}
