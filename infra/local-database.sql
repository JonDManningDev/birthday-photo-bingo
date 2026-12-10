BEGIN;
SELECT pg_advisory_xact_lock(21001);
SELECT format('CREATE ROLE bingo_migrator LOGIN PASSWORD %L', pg_read_file('/run/secrets/migration_password'))
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bingo_migrator')
\gexec
SELECT format('CREATE ROLE bingo_app LOGIN PASSWORD %L', pg_read_file('/run/secrets/runtime_password'))
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bingo_app')
\gexec
ALTER DATABASE birthday_photo_bingo OWNER TO bingo_migrator;
ALTER DEFAULT PRIVILEGES FOR ROLE bingo_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bingo_app;
COMMIT;
