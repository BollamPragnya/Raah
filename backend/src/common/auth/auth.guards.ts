import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../errors/app-error';
import { setContextUser } from '../context/request-context';
import { IS_PUBLIC_KEY, OPTIONAL_AUTH_KEY, ROLES_KEY } from './auth.decorators';
import { hasAnyRole, RoleName } from './auth.types';
import { JwtKeys } from './jwt-keys';
import { tabsForPath } from './tab-routes';
import { TabGrants } from './tab-grants.service';
import { PrismaService } from '../prisma/prisma.service';

/** Global guard: every route needs a valid access token unless @Public / @OptionalAuth. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly keys: JwtKeys,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;
    const optional = this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH_KEY, targets);

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.header('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) {
      if (optional) return true;
      throw new AppError('UNAUTHENTICATED');
    }
    try {
      req.user = await this.keys.verifyAccessToken(token);
    } catch {
      if (optional) return true;
      throw new AppError('UNAUTHENTICATED', 'Access token is invalid or expired');
    }

    // Live security enforcement: ensure user is active and session is not revoked
    if (req.user) {
      if (req.user.sid) {
        const session = await this.prisma.session.findUnique({
          where: { id: req.user.sid },
          select: { revokedAt: true, expiresAt: true, user: { select: { status: true, deletedAt: true } } },
        });
        if (!session || session.revokedAt || session.expiresAt <= new Date()) {
          if (optional) return true;
          throw new AppError('UNAUTHENTICATED', 'Session has been revoked or expired');
        }
        if (session.user.status !== 'ACTIVE' || session.user.deletedAt) {
          if (optional) return true;
          throw new AppError('UNAUTHENTICATED', 'Account is suspended or deactivated');
        }
      } else {
        const user = await this.prisma.user.findUnique({
          where: { id: req.user.sub },
          select: { status: true, deletedAt: true },
        });
        if (!user || user.status !== 'ACTIVE' || user.deletedAt) {
          if (optional) return true;
          throw new AppError('UNAUTHENTICATED', 'Account is suspended or deactivated');
        }
      }

      setContextUser(req.user.sub);
    }

    return true;
  }
}

/** Global guard: enforces @Roles(...) after authentication. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly grants: TabGrants,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const roles = this.reflector.getAllAndOverride<RoleName[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles?.length) return true;
    const req = context.switchToHttp().getRequest<Request>();
    const user = req.user;
    if (!user) throw new AppError('UNAUTHENTICATED');
    if (hasAnyRole(user, roles)) return true;
    // Not a role the route lists: staff may still have been given the admin tab this path belongs to.
    if (user.kind === 'staff') {
      const path = req.path.replace(/^\/api\/v\d+\//, '');
      if (await this.grants.allows(user.roles, tabsForPath(path))) return true;
    }
    throw new AppError('FORBIDDEN', 'Insufficient role');
  }
}
