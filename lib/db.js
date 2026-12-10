import { Pool } from 'pg';

let pool;
if (!globalThis.__pool) {
  globalThis.__pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    max: 5,
  });
}
pool = globalThis.__pool;

export default pool;
export const q = (text, params) => pool.query(text, params);
