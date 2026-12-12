import { betterAuth } from 'better-auth';
import type { BetterAuthOptions } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { Pool } from 'pg';

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const options: BetterAuthOptions = {
  database: pool,
  emailAndPassword: { enabled: true, disableSignUp: process.env.DISABLE_SIGN_UP === 'true' },
};

export const auth = betterAuth(options);

await (await getMigrations(auth.options)).runMigrations();
