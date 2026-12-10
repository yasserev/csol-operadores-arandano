BEGIN;

-- Nueva lógica: solo operador (calibrado) y administrador (maestros/usuarios).
-- Los roles jefe, pesador, reporte y creador se retiran del sistema.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;

-- No se eliminan usuarios: se convierten a operador y se dejan inactivos para que
-- el administrador decida a quién reactivar desde Administración → Usuarios.
UPDATE users
   SET role = 'operador', active = FALSE
 WHERE role IN ('jefe', 'pesador', 'reporte', 'creador');

ALTER TABLE users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'operador'));

-- NOTA: las tablas de datos del pesador (muestreos_pesador, cultivos, variedades,
-- tecnologias, deshidrataciones, clientes) y de documentos (docs_*) se conservan
-- como histórico; la aplicación ya no las utiliza.

COMMIT;
