import { betterAuth } from 'better-auth';
import { auth, pool } from './mastra/auth.ts';

const [email, name] = process.argv.slice(2);

const { user } = await betterAuth({ ...auth.options, emailAndPassword: { enabled: true } }).api.signUpEmail({
  body: { email, name, password: process.env.PASSWORD! },
});
console.log(`Created ${user.email}`);
await pool.end();
