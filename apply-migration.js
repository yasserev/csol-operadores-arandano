require('dotenv').config();
require('dotenv').config({ path: '.env.local', quiet: true });
if (!process.env.DATABASE_URL) { console.error('Falta DATABASE_URL'); process.exit(1); }
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: true });
(async () => {
  const file = process.argv[2];
  if (!file) { console.error('Uso: node apply-migration.js <archivo.sql>'); process.exit(1); }
  const sql = fs.readFileSync(path.join(__dirname, 'migrations', file), 'utf8');
  await pool.query(sql);
  const { rows: cons } = await pool.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname='users_role_check'");
  console.log('OK:', JSON.stringify(cons));
  await pool.end();
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
