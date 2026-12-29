import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { APP_CONFIG, AppConfig } from '../../config/app.config';
import { currentTenant } from '../tenant/tenant-context';
import { describeDbStartupError } from './db-errors';

export type Tx = Prisma.TransactionClient;

/** Who a transaction acts for, as far as Row-Level Security is concerned. */
export interface DbContext {
  /** A tenant request: only that tenant's rows are visible and writable. */
  tenantId?: string;
  /** A branch-limited member: only that branch's rows inside the tenant. */
  branchId?: string;
  /** Audited platform staff or a platform job: every tenant's rows. Never derived from a client-supplied value. */
  platform?: boolean;
}

/** Transaction-local (the `true` below): the setting ends with the transaction, so a pooled connection never leaks it. */
export async function applyDbContext(tx: Tx, ctx: DbContext): Promise<void> {
  if (ctx.tenantId) await tx.$executeRaw`SELECT set_config('app.tenant_id', ${ctx.tenantId}, true)`;
  if (ctx.branchId) await tx.$executeRaw`SELECT set_config('app.branch_id', ${ctx.branchId}, true)`;
  if (ctx.platform) await tx.$executeRaw`SELECT set_config('app.platform', 'on', true)`;
}

/** Prisma model delegates (prisma.booking, prisma.tenantLead ...), by the property name they have on the client. */
const MODELS: ReadonlySet<string> = new Set(Prisma.dmmf.datamodel.models.map((m) => m.name.charAt(0).toLowerCase() + m.name.slice(1)));
const RAW = new Set(['$queryRaw', '$executeRaw', '$queryRawUnsafe', '$executeRawUnsafe']);

/**
 * The database connection a request uses. Code that is not acting for a business (staff, customers, jobs, event
 * handlers) uses the main connection. Code running inside a verified tenant request uses a SECOND connection, logged in
 * as a role that cannot bypass Row-Level Security, and every statement it runs goes through its own short transaction that
 * first sets the tenant (transaction-local, so a pooled connection never carries one request's tenant into the next).
 * A tenant request therefore has no way to reach another business's rows, whatever a query forgets to filter on.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  /** Set when RLS is enforced. Tenant requests use it; nothing else does. */
  private tenantClient?: PrismaClient;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    super({
      datasourceUrl: cfg.DATABASE_URL,
      log: [
        { emit: 'event', level: 'error' },
        { emit: 'event', level: 'warn' },
      ],
    });
    // Unique-violation errors are an expected control-flow signal here (idempotency
    // keys, inbox dedupe, claim-by-insert) and are handled by the callers; don't log them as errors.
    const on = (this as unknown as { $on: (event: string, cb: (e: { message: string }) => void) => void }).$on.bind(this);
    on('error', (e) => {
      if (!/Unique constraint failed/i.test(e.message)) this.logger.error(e.message);
    });
    on('warn', (e) => this.logger.warn(e.message));

    if (cfg.rlsEnforced && cfg.TENANT_DATABASE_URL) {
      this.tenantClient = new PrismaClient({ datasourceUrl: cfg.TENANT_DATABASE_URL, log: [{ emit: 'event', level: 'warn' }] });
      // The proxy hands the tenant connection to code that runs inside a tenant request, and the main one to everyone else.
      return new Proxy(this, {
        get: (target, prop, receiver) => {
          const tenant = typeof prop === 'string' ? currentTenant() : undefined;
          if (tenant && typeof prop === 'string') {
            if (MODELS.has(prop)) return this.tenantModel(prop, tenant);
            if (RAW.has(prop)) return (...args: unknown[]) => this.tenantRun(tenant, (tx) => (tx as unknown as Record<string, (...a: unknown[]) => unknown>)[prop]!(...args));
            if (prop === '$transaction') return <T>(fn: (tx: Tx) => Promise<T>, opts?: { timeout?: number; maxWait?: number }) => this.tenantClient!.$transaction(async (tx) => { await applyDbContext(tx, { tenantId: tenant.tenantId, branchId: tenant.branchId }); return fn(tx); }, opts);
          }
          const value = Reflect.get(target, prop, target);
          // Class methods (inTransaction, scoped) must see the proxy so their own queries are routed too; Prisma's own methods need the real client.
          return typeof value === 'function' ? (Object.prototype.hasOwnProperty.call(PrismaService.prototype, prop) ? value.bind(receiver) : value.bind(target)) : value;
        },
      });
    }
  }

  /** One statement of a tenant request: a transaction of its own that sets the tenant first and ends with the statement. */
  private tenantRun<T>(tenant: { tenantId: string; branchId?: string }, fn: (tx: Tx) => Promise<T> | T): Promise<T> {
    return this.tenantClient!.$transaction(async (tx) => {
      await applyDbContext(tx, { tenantId: tenant.tenantId, branchId: tenant.branchId });
      return fn(tx);
    });
  }

  private tenantModel(model: string, tenant: { tenantId: string; branchId?: string }): unknown {
    return new Proxy({}, { get: (_t, op) => (typeof op === 'string' ? (...args: unknown[]) => this.tenantRun(tenant, (tx) => (tx as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>)[model]![op]!(...args)) : undefined) });
  }

  /** The connection checks that make RLS real. Called once at start-up when RLS is enforced. */
  async tenantConnection(): Promise<PrismaClient | undefined> {
    return this.tenantClient;
  }

  async onModuleInit(): Promise<void> {
    if (this.cfg.SKIP_DB_CONNECT) return;
    try {
      await this.$connect();
    } catch (err) {
      // A raw Prisma stack trace is no help on a first run; say what to do instead.
      const hint = describeDbStartupError(err, this.cfg.DATABASE_URL);
      if (hint) {
        this.logger.error(hint);
        throw new Error(hint, { cause: err });
      }
      throw err;
    }
    this.logger.log('Database connected');
  }

  async onModuleDestroy(): Promise<void> {
    await this.tenantClient?.$disconnect();
    await this.$disconnect();
  }

  /**
   * Serializable-enough transaction wrapper for money/inventory flows. Retries
   * on serialization failures / deadlocks (Postgres 40001 / 40P01).
   */
  async inTransaction<T>(fn: (tx: Tx) => Promise<T>, opts: { retries?: number; timeoutMs?: number } = {}): Promise<T> {
    const retries = opts.retries ?? 3;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.$transaction(
          async (tx) => {
            // A tenant request carries its verified tenant into every transaction it opens (harmless while RLS is off).
            const tenant = currentTenant();
            if (tenant) await applyDbContext(tx, { tenantId: tenant.tenantId, branchId: tenant.branchId });
            return fn(tx);
          },
          { timeout: opts.timeoutMs ?? 15_000, maxWait: 5_000 },
        );
      } catch (err) {
        const code = (err as { code?: string }).code;
        const retryable = code === 'P2034' || code === 'P2028';
        if (!retryable || attempt >= retries) throw err;
        await new Promise((r) => setTimeout(r, 20 * 2 ** attempt + Math.random() * 20));
      }
    }
  }

  /** A transaction with an explicit Row-Level Security context (a tenant, or platform). */
  scoped<T>(ctx: DbContext, fn: (tx: Tx) => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<T> {
    return this.$transaction(async (tx) => {
      await applyDbContext(tx, ctx);
      return fn(tx);
    }, { timeout: opts.timeoutMs ?? 15_000, maxWait: 5_000 });
  }
}
