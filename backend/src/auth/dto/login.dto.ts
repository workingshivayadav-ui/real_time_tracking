import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'dispatch@luxdrive.io' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Chauffeur@2026' })
  @IsString()
  @MinLength(6)
  password!: string;
}

