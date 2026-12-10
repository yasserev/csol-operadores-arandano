-- Creación de esquema pesos-arandano (Neon/Postgres)
-- Versión solo operador + administrador: programa, calibrado de pesómetros y muestreos.
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operador')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  puesto TEXT,
  firma TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS lineas (
  id SERIAL PRIMARY KEY,
  codigo TEXT UNIQUE NOT NULL,
  nombre TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT
);
CREATE TABLE IF NOT EXISTS pesometros (
  id SERIAL PRIMARY KEY,
  linea_id INTEGER NOT NULL REFERENCES lineas(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  UNIQUE (linea_id, codigo)
);

CREATE TABLE IF NOT EXISTS formatos (id SERIAL PRIMARY KEY, nombre TEXT UNIQUE NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), created_by TEXT);
CREATE TABLE IF NOT EXISTS controladores (id SERIAL PRIMARY KEY, nombre TEXT UNIQUE NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), created_by TEXT);

CREATE TABLE IF NOT EXISTS programas (
  id SERIAL PRIMARY KEY,
  fecha DATE NOT NULL,
  turno TEXT NOT NULL CHECK (turno IN ('Turno 1','Turno 2')),
  linea_id INTEGER NOT NULL REFERENCES lineas(id),
  formato_id INTEGER NOT NULL REFERENCES formatos(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  UNIQUE (fecha, turno, linea_id, formato_id)
);

CREATE TABLE IF NOT EXISTS calibraciones (
  id SERIAL PRIMARY KEY,
  programa_id INTEGER NOT NULL REFERENCES programas(id),
  controlador_id INTEGER REFERENCES controladores(id),
  peso_objetivo NUMERIC(8,2),
  peso_min NUMERIC(8,2),
  peso_max NUMERIC(8,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  UNIQUE (programa_id)
);

CREATE TABLE IF NOT EXISTS config_pesometro (
  id SERIAL PRIMARY KEY,
  calibracion_id INTEGER NOT NULL REFERENCES calibraciones(id),
  pesometro_id INTEGER NOT NULL REFERENCES pesometros(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('inicial','correccion')),
  vibrado_fino NUMERIC(8,2), vibrado_rapido NUMERIC(8,2), fusion_auto NUMERIC(8,2),
  confirmado BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  UNIQUE (calibracion_id, pesometro_id, tipo)
);

CREATE TABLE IF NOT EXISTS muestreos_calibracion (
  id SERIAL PRIMARY KEY,
  config_pesometro_id INTEGER NOT NULL REFERENCES config_pesometro(id) ON DELETE CASCADE,
  pesomin NUMERIC(8,2), pesomax NUMERIC(8,2),
  valores JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  UNIQUE (config_pesometro_id) -- una sola ronda de muestreos por configuración
);
