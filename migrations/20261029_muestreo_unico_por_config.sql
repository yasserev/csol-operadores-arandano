BEGIN;

-- Una configuración de pesómetro tiene una sola ronda de muestreos.
-- 1) Limpiar rondas duplicadas ya registradas (conserva la más reciente por configuración).
DELETE FROM muestreos_calibracion
WHERE id NOT IN (SELECT MAX(id) FROM muestreos_calibracion GROUP BY config_pesometro_id);

-- 2) Imponer la regla a nivel de base de datos.
CREATE UNIQUE INDEX IF NOT EXISTS muestreos_calibracion_config_unique
  ON muestreos_calibracion (config_pesometro_id);

COMMIT;
