BEGIN;

-- El rol que realiza el calibrado pasa de "controlador" a "operador".
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
UPDATE users SET role = 'operador' WHERE role = 'controlador';
ALTER TABLE users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'jefe', 'operador', 'pesador'));

-- La persona seleccionada en los datos generales es el controlador.
DO $$
BEGIN
  IF to_regclass('public.operadores') IS NOT NULL
     AND to_regclass('public.controladores') IS NULL THEN
    ALTER TABLE operadores RENAME TO controladores;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'calibraciones'
      AND column_name = 'operador_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'calibraciones'
      AND column_name = 'controlador_id'
  ) THEN
    ALTER TABLE calibraciones RENAME COLUMN operador_id TO controlador_id;
  END IF;
END $$;

-- Mantener nombres internos coherentes sin afectar los datos ni las relaciones.
DO $$
BEGIN
  IF to_regclass('public.operadores_id_seq') IS NOT NULL
     AND to_regclass('public.controladores_id_seq') IS NULL THEN
    ALTER SEQUENCE operadores_id_seq RENAME TO controladores_id_seq;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'operadores_pkey') THEN
    ALTER TABLE controladores RENAME CONSTRAINT operadores_pkey TO controladores_pkey;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'operadores_nombre_key') THEN
    ALTER TABLE controladores RENAME CONSTRAINT operadores_nombre_key TO controladores_nombre_key;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'calibraciones_operador_id_fkey') THEN
    ALTER TABLE calibraciones RENAME CONSTRAINT calibraciones_operador_id_fkey TO calibraciones_controlador_id_fkey;
  END IF;
END $$;

COMMIT;
