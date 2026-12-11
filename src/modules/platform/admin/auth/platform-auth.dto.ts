import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Length,
  Matches,
} from 'class-validator';

export class PlatformSignInDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @Length(5, 200)
  email: string;

  @IsString()
  @IsNotEmpty({ message: 'Enter your password.' })
  @Length(1, 200)
  password: string;
}

export class VerifyPlatformOtpDto {
  @IsString()
  @IsNotEmpty()
  challengeToken: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: 'Enter the six-digit code from your email.' })
  code: string;
}

export class ResendPlatformOtpDto {
  @IsString()
  @IsNotEmpty()
  challengeToken: string;
}

export class AcceptPlatformInvitationDto {
  @IsString()
  @IsNotEmpty()
  token: string;

  @IsString()
  @Length(2, 120)
  name: string;

  @IsString()
  @Length(10, 200)
  password: string;
}
