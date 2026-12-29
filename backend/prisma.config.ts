import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI settings. They used to live under "prisma" in package.json, which Prisma 7 no longer reads.
 * Having this file also stops the CLI loading .env by itself, hence the dotenv import above.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
});
