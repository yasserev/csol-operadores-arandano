BEGIN;

-- Rol "creador" para el sistema de documentos/firmas
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'jefe', 'operador', 'pesador', 'reporte', 'creador'));

-- Puesto en la empresa e imagen de firma (data URL base64)
ALTER TABLE users ADD COLUMN IF NOT EXISTS puesto TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS firma TEXT;

-- Maestro de formatos de documento (plantillas de PDF)
CREATE TABLE IF NOT EXISTS docs_formatos (
  id SERIAL PRIMARY KEY,
  codigo TEXT UNIQUE NOT NULL,           -- ej. PE-SG31-203-01
  nombre TEXT NOT NULL,                  -- ej. CONTROL DE PESOS - ARÁNDANO FRESCO
  fuente TEXT NOT NULL,                  -- clave de la fuente de datos: 'control_pesos'
  puestos JSONB NOT NULL DEFAULT '[]',   -- [{puesto:'CONTROLADOR',orden:1},...] configurable
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT
);

-- Accesos: usuario × formato (+ puede crear reportes)
CREATE TABLE IF NOT EXISTS docs_accesos (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  formato_id INTEGER NOT NULL REFERENCES docs_formatos(id) ON DELETE CASCADE,
  puede_crear BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (user_id, formato_id)
);

-- Reportes generados (snapshot congelado)
CREATE TABLE IF NOT EXISTS docs_reportes (
  id SERIAL PRIMARY KEY,
  formato_id INTEGER NOT NULL REFERENCES docs_formatos(id),
  params JSONB NOT NULL,                 -- {fecha, turno, linea, viaje, formato}
  snapshot JSONB NOT NULL,               -- datos generales + rondas congelados
  observacion TEXT,
  estado TEXT NOT NULL DEFAULT 'creado', -- creado | firmado (informativo)
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT
);

-- Firmas aplicadas
CREATE TABLE IF NOT EXISTS docs_firmas (
  id SERIAL PRIMARY KEY,
  reporte_id INTEGER NOT NULL REFERENCES docs_reportes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  nombre TEXT NOT NULL,
  puesto TEXT NOT NULL,
  firma TEXT NOT NULL,                   -- imagen (data URL) copiada del usuario al firmar
  fecha_firma TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (reporte_id, user_id)
);

-- Seed: formato de control de pesos con 3 puestos de firma
INSERT INTO docs_formatos (codigo, nombre, fuente, puestos, created_by)
VALUES ('PE-SG31-203-01', 'CONTROL DE PESOS - ARÁNDANO FRESCO', 'control_pesos',
        '[{"puesto":"CONTROLADOR","orden":1},{"puesto":"JEFE DE TURNO","orden":2},{"puesto":"SIG PROCESO","orden":3}]'::jsonb,
        'sistema')
ON CONFLICT (codigo) DO NOTHING;

COMMIT;
