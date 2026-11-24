import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // Intentionally not env(): env() throws when the variable is missing,
  // which would break commands that do not need a database (e.g. generate).
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
