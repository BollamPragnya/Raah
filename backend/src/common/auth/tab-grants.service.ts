import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** Tabs an admin has switched on for a role beyond its defaults (role_tab_access rows with enabled = true). Cached briefly. */
@Injectable()
export class TabGrants {
  private cache?: { at: number; grants: Map<string, Set<string>> };

  constructor(private readonly prisma: PrismaService) {}

  /** True when any of these roles was granted a tab that covers this path. */
  async allows(roles: readonly string[], tabs: readonly string[]): Promise<boolean> {
    if (tabs.length === 0) return false;
    const { grants } = await this.load();
    return roles.some((r) => tabs.some((t) => grants.get(r)?.has(t)));
  }

  /** Called after an admin changes access so the change is felt at once on this instance. */
  clear(): void {
    this.cache = undefined;
  }

  private async load() {
    if (this.cache && Date.now() - this.cache.at < 15_000) return this.cache;
    const rows = await this.prisma.roleTabAccess.findMany({ where: { enabled: true } });
    const grants = new Map<string, Set<string>>();
    for (const r of rows) grants.set(r.role, (grants.get(r.role) ?? new Set()).add(r.tab));
    this.cache = { at: Date.now(), grants };
    return this.cache;
  }
}
