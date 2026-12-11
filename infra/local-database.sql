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
SELECT format('CREATE ROLE bingo_worker LOGIN PASSWORD %L', pg_read_file('/run/secrets/worker_password'))
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bingo_worker')
\gexec
CREATE SCHEMA IF NOT EXISTS graphile_worker AUTHORIZATION bingo_worker;
CREATE SCHEMA IF NOT EXISTS jobs_api AUTHORIZATION bingo_worker;
SET LOCAL ROLE bingo_worker;
CREATE TABLE IF NOT EXISTS graphile_worker.migrations (
  id integer PRIMARY KEY, ts timestamptz DEFAULT now() NOT NULL, breaking boolean DEFAULT false NOT NULL
);
CREATE OR REPLACE FUNCTION jobs_api.enqueue_photo_processing(version_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $enqueue$
BEGIN
  PERFORM graphile_worker.add_job('process_photo', json_build_object('photoVersionId', version_id),
    job_key := 'process_photo:' || version_id);
END;
$enqueue$;
REVOKE ALL ON FUNCTION jobs_api.enqueue_photo_processing(uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA jobs_api TO bingo_app;
GRANT EXECUTE ON FUNCTION jobs_api.enqueue_photo_processing(uuid) TO bingo_app;
COMMIT;
