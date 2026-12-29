import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { PrismaService } from './prisma.service';

export interface RlsReport {
  ok: boolean;
  problems: string[];
}

/**
 * Proves Row-Level Security is actually in force before the API serves a request. Enforcing it in configuration only
 * means nothing if the database role can bypass it or a table was never switched on, so the process asks the database and
 * refuses to start (fail closed) when the answer is wrong. Runs in `enforce` mode only.
 */
@Injectable()
export class RlsGuard implements OnModuleInit {
  private readonly logger = new Logger(RlsGuard.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.cfg.SKIP_DB_CONNECT) return;
    if (!this.cfg.rlsEnforced) {
      if (this.cfg.isProduction) this.logger.warn('Row-Level Security is NOT enforced (RLS_MODE=off). Tenant isolation relies on application checks alone.');
      return;
    }
    const r = await this.check();
    if (!r.ok) throw new Error(`Row-Level Security is not set up correctly, refusing to start:\n - ${r.problems.join('\n - ')}\nSee deployment/db/create-app-role.sql.`);
    this.logger.log('Row-Level Security verified: tenant requests run as a role that cannot bypass it');
  }

  async check(): Promise<RlsReport> {
    const problems: string[] = [];
    const tenant = await this.prisma.tenantConnection();
    if (!tenant) return { ok: false, problems: ['TENANT_DATABASE_URL is not configured'] };

    const [main] = await this.prisma.$queryRaw<Array<{ who: string; strong: boolean }>>`SELECT current_user::text AS who, (rolsuper OR rolbypassrls) AS strong FROM pg_roles WHERE rolname = current_user`;
    const [app] = await tenant.$queryRaw<Array<{ who: string; strong: boolean }>>`SELECT current_user::text AS who, (rolsuper OR rolbypassrls) AS strong FROM pg_roles WHERE rolname = current_user`;
    if (!main?.strong) problems.push(`the main connection (${main?.who}) must be a superuser or have BYPASSRLS, or staff, customers and jobs would see nothing`);
    if (app?.strong) problems.push(`the tenant connection (${app.who}) can bypass Row-Level Security; use the anytymfly_app role`);
    if (app && main && app.who === main.who) problems.push('the tenant connection logs in as the same role as the main connection');
    if (app && app.who !== 'anytymfly_app') problems.push(`the tenant connection must log in as anytymfly_app (it is ${app.who}): the policies recognise that role`);

    const off = await this.prisma.$queryRaw<Array<{ name: string }>>`
      SELECT t AS name FROM unnest(tenant_rls_tables()) AS t
      WHERE NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relname = t AND c.relkind = 'r' AND c.relrowsecurity AND c.relforcerowsecurity)`;
    if (off.length) problems.push(`Row-Level Security is not switched on for: ${off.map((o) => o.name).join(', ')} (run SELECT tenant_rls_enable())`);

    try {
      const [probe] = await tenant.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.platform', 'on', true)`;
        return tx.$queryRaw<Array<{ platform: boolean }>>`SELECT app_is_platform() AS platform`;
      });
      if (probe?.platform) problems.push('the tenant connection could assert platform access');
      await tenant.$queryRaw`SELECT 1 FROM users LIMIT 1`;
    } catch (e) {
      problems.push(`the tenant connection cannot read the database: ${(e as Error).message.split('\n')[0]} (grant it the privileges in create-app-role.sql)`);
    }
    return { ok: problems.length === 0, problems };
  }
}
