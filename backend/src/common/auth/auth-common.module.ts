import { Global, Module } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard } from './auth.guards';
import { JwtKeys } from './jwt-keys';
import { PolicyService } from './policy.service';
import { TabGrants } from './tab-grants.service';

@Global()
@Module({
  providers: [JwtKeys, JwtAuthGuard, RolesGuard, PolicyService, TabGrants],
  exports: [JwtKeys, JwtAuthGuard, RolesGuard, PolicyService, TabGrants],
})
export class AuthCommonModule {}
