require('dotenv').config();
require('dotenv').config({ path: '.env.local', quiet: true });
if (!process.env.DATABASE_URL) {
  console.error('Falta DATABASE_URL');
  process.exit(1);
}
const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: true },
});

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);

  // Usuario inicial opcional. No hay credenciales por defecto en el código.
  // En una base vacía defina INITIAL_ADMIN_USER, INITIAL_ADMIN_PASSWORD
  // (y opcionalmente INITIAL_ADMIN_NAME) antes de ejecutar la migración.
  const username = (process.env.INITIAL_ADMIN_USER || '').trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD || '';
  const fullName = (process.env.INITIAL_ADMIN_NAME || '').trim() || 'Administrador';

  if (username && password) {
    if (password.length < 8) {
      throw new Error('INITIAL_ADMIN_PASSWORD debe tener al menos 8 caracteres');
    }
    await pool.query(
      `INSERT INTO users (username, password_hash, full_name, role, created_by)
       VALUES ($1,$2,$3,'admin','sistema')
       ON CONFLICT (username) DO NOTHING`,
      [username, bcrypt.hashSync(password, 10), fullName]
    );
    console.log(`Usuario inicial "${username}" asegurado (rol admin).`);
  } else {
    console.log(
      'Aviso: no se creó usuario inicial. Defina INITIAL_ADMIN_USER e INITIAL_ADMIN_PASSWORD ' +
        'si la base está vacía; de lo contrario gestione los usuarios desde Administración.'
    );
  }

  const { rows } = await pool.query('SELECT COUNT(*) FROM users');
  console.log('OK. Tablas creadas. Usuarios:', rows[0].count);
  await pool.end();
})().catch((e) => {
  console.error('ERROR:', e.message);
  process.exit(1);
});
