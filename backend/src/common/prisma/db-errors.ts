/**
 * Turns the Prisma errors people hit on a first run into an instruction they can follow.
 * Never includes the password: only host, port and database name are taken from the URL.
 */
export function describeDbStartupError(err: unknown, databaseUrl: string): string | undefined {
  const code = (err as { errorCode?: string; code?: string } | undefined)?.errorCode ?? (err as { code?: string } | undefined)?.code;
  const where = describeTarget(databaseUrl);
  switch (code) {
    case 'P1003':
      return `The database "${where.database}" does not exist on ${where.server}. Create it and apply the migrations: npm run db:create && npm run db:deploy`;
    case 'P1001':
      return `Cannot reach PostgreSQL at ${where.server}. Check that it is running (npm run db:local starts a throw-away one on port 54329) and that DATABASE_URL points at it.`;
    case 'P1000':
      return `PostgreSQL at ${where.server} refused the user name or password in DATABASE_URL. If the password contains characters such as @, :, / or #, URL-encode them (for example @ becomes %40).`;
    default:
      return undefined;
  }
}

function describeTarget(databaseUrl: string): { server: string; database: string } {
  try {
    const u = new URL(databaseUrl);
    return { server: `${u.hostname || 'localhost'}:${u.port || '5432'}`, database: decodeURIComponent(u.pathname.replace(/^\//, '')) || 'postgres' };
  } catch {
    return { server: 'the configured server', database: 'the configured database' };
  }
}
