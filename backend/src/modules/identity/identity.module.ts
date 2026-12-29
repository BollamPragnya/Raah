import { Module } from '@nestjs/common';
import { IdentityAccounts } from './application/accounts.service';
import { AuthService } from './application/auth.service';
import { IdentityDirectory } from './application/identity-directory.service';
import { OtpService } from './application/otp.service';
import { ProfileService } from './application/profile.service';
import { SessionService } from './application/session.service';
import { StaffAuthService } from './application/staff-auth.service';
import { JwksOAuthVerifier, OAUTH_VERIFIER } from './infrastructure/oauth-verifier';
import { AuthController } from './presentation/auth.controller';
import { MeController } from './presentation/me.controller';
import { StaffAuthController } from './presentation/staff-auth.controller';

@Module({
  controllers: [AuthController, StaffAuthController, MeController],
  providers: [
    AuthService,
    OtpService,
    SessionService,
    StaffAuthService,
    ProfileService,
    IdentityDirectory,
    IdentityAccounts,
    JwksOAuthVerifier,
    { provide: OAUTH_VERIFIER, useExisting: JwksOAuthVerifier },
  ],
  exports: [IdentityDirectory, IdentityAccounts, ProfileService],
})
export class IdentityModule {}
