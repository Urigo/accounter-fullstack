-- Make a local copy of production enforce tenant isolation the way production does.
--
-- Run by scripts/fetch-prod-db.sh (after the restore, and as `lockdown <name>`), connected as
-- postgres to the copy. Guide: docs/operations/prod-db-local-copy.md ("Tenant isolation").
--
-- A copy is restored with --no-owner, so postgres owns every object, and the server would connect
-- as postgres too. A superuser skips every row-level security policy, FORCE or not, and so does a
-- view it owns: views run with their owner's rights. So the copy showed every tenant's rows,
-- whatever business scope the request set.
--
-- In production the app logs in as, and the objects belong to, roles that are neither superuser nor
-- BYPASSRLS, and FORCE ROW LEVEL SECURITY holds the owner to the policies. This mirrors that with
-- one local role, accounter_local_app, which owns everything in accounter_schema and is what the
-- server connects as. The policies read session settings (app.current_business_id,
-- app.current_business_scope), not current_user, so the role's name does not matter.
--
-- Idempotent: run it again after migrating a copy as postgres, to hand over what the migration
-- created.
-- The password is well known, like the dev container's own postgres login: the script refuses to
-- restore into a container whose port is reachable from other machines.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'accounter_local_app') THEN
    CREATE ROLE accounter_local_app LOGIN PASSWORD 'accounter_local_app';
  END IF;
END
$$;

-- Re-asserted on every run, so a role someone widened by hand is narrowed again.
ALTER ROLE accounter_local_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION INHERIT;

DO $$
DECLARE
  target CONSTANT name := 'accounter_local_app';
  obj record;
BEGIN
  EXECUTE format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO %I', current_database(), target);
  EXECUTE format('ALTER SCHEMA accounter_schema OWNER TO %I', target);

  -- Tables, views, materialized views and foreign tables. ALTER TABLE also hands over the indexes
  -- and the sequences that belong to a column (serial and identity).
  FOR obj IN
    SELECT c.oid::regclass AS ident, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'accounter_schema'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND pg_get_userbyid(c.relowner) <> target
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format(
      'ALTER %s %s OWNER TO %I',
      CASE obj.relkind
        WHEN 'v' THEN 'VIEW'
        WHEN 'm' THEN 'MATERIALIZED VIEW'
        WHEN 'f' THEN 'FOREIGN TABLE'
        ELSE 'TABLE'
      END,
      obj.ident,
      target);
  END LOOP;

  -- Sequences that belong to no column (those that do moved with their table above).
  FOR obj IN
    SELECT c.oid::regclass AS ident
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'accounter_schema'
      AND c.relkind = 'S'
      AND pg_get_userbyid(c.relowner) <> target
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype IN ('a', 'i', 'e'))
  LOOP
    EXECUTE format('ALTER SEQUENCE %s OWNER TO %I', obj.ident, target);
  END LOOP;

  -- Functions, procedures and aggregates, including the SECURITY DEFINER helpers that the
  -- policies call.
  FOR obj IN
    SELECT p.oid::regprocedure AS ident, p.prokind
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'accounter_schema'
      AND pg_get_userbyid(p.proowner) <> target
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format(
      'ALTER %s %s OWNER TO %I',
      CASE obj.prokind WHEN 'a' THEN 'AGGREGATE' ELSE 'ROUTINE' END,
      obj.ident,
      target);
  END LOOP;

  -- Enums, domains, composite and range types. A table's row type and every array type move with
  -- the object they belong to.
  FOR obj IN
    SELECT t.oid::regtype AS ident, t.typtype
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'accounter_schema'
      AND pg_get_userbyid(t.typowner) <> target
      AND t.typelem = 0
      AND t.typtype <> 'm'
      AND (t.typrelid = 0
        OR (SELECT c.relkind FROM pg_class c WHERE c.oid = t.typrelid) = 'c')
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format(
      'ALTER %s %s OWNER TO %I',
      CASE obj.typtype WHEN 'd' THEN 'DOMAIN' ELSE 'TYPE' END,
      obj.ident,
      target);
  END LOOP;
END
$$;
