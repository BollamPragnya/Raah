import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import { AuthUser, RoleName } from './auth.types';

export const IS_PUBLIC_KEY = 'is-public';
export const ROLES_KEY = 'required-roles';
export const OPTIONAL_AUTH_KEY = 'optional-auth';

/** Route needs no token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
/** Token is validated if present but anonymous access is allowed (e.g. search, guest cart). */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH_KEY, true);
/** Route needs one of these roles (SUPER_ADMIN always passes). */
export const Roles = (...roles: RoleName[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<Request>().user as AuthUser;
});

export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const fwd = req.header('x-forwarded-for');
  return fwd ? fwd.split(',')[0]!.trim() : (req.ip ?? 'unknown');
});
