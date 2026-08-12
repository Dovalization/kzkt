-- Runs once, when the postgres volume is first created. `compose.yaml` mounts
-- it into `/docker-entrypoint-initdb.d`, which the image only executes against
-- an empty data directory — so editing this file does nothing until
-- `pnpm dev:reset` drops the volume.
--
-- `kzkt_dev` is created by the image from POSTGRES_DB. These are the other two.

-- What `pnpm test:db` truncates on every run. A separate database rather than a
-- separate server: on a real Postgres a database IS the isolation boundary,
-- unlike the `prisma dev` server this replaced, where a row written through one
-- database name was readable through another on the same port.
CREATE DATABASE kzkt_test;

-- `prisma migrate dev` needs somewhere to replay migrations from scratch to
-- work out what changed. The old local server would not host one, which is why
-- every migration in `prisma/migrations` up to Phase 16 was hand-written from
-- `prisma migrate diff`. Prisma creates and drops its own shadow database when
-- the user has permission, and `kzkt` is the superuser here — this exists so
-- that a `shadowDatabaseUrl` can be pointed somewhere fixed if that ever stops
-- being true.
CREATE DATABASE kzkt_shadow;
