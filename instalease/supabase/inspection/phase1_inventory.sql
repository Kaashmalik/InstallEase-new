-- Phase 1 schema discovery, recorded 30 November 2026.
-- Run only against an explicitly authorized staging project.
-- This is NOT a migration: no DDL, application writes, RPC calls, or customer
-- records. Function bodies/default expressions are deliberately not exported:
-- they may contain embedded credentials in an older deployment.
-- Treat the resulting metadata as restricted; review before sharing.
--
-- From instalease/, after an operator supplies an authorized STAGING_DB_URL:
--   psql "$STAGING_DB_URL" -X -v ON_ERROR_STOP=1 \
--     -f supabase/inspection/phase1_inventory.sql
-- Do not put passwords or connection strings in committed files.

BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';

-- 1. Environment identity and migration-history availability, not its contents.
SELECT current_database() AS database_name,
       current_user AS inspecting_role,
       current_setting('server_version') AS postgres_version,
       CURRENT_TIMESTAMP AS inspected_at,
       to_regclass('supabase_migrations.schema_migrations') AS migration_history;

-- 2. Tables expected by the checked-in application and V2-compatible schema.
WITH expected(table_name) AS (
  VALUES ('shops'), ('users'), ('customers'), ('guarantors'), ('contracts'),
         ('installments'), ('payments'), ('late_fees'), ('notifications'),
         ('reminders_log'), ('audit_logs'), ('shop_applications'),
         ('notification_settings'), ('payment_slips'), ('subscription_plans'),
         ('user_settings')
)
SELECT expected.table_name,
       c.oid IS NOT NULL AS exists_in_public,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced
FROM expected
LEFT JOIN pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_class c ON c.relnamespace = n.oid
  AND c.relname = expected.table_name AND c.relkind IN ('r', 'p')
ORDER BY expected.table_name;

-- 3. Column contracts, especially generated financial values and payment fields.
SELECT table_schema, table_name, ordinal_position, column_name,
       data_type, udt_name, is_nullable, is_generated,
       numeric_precision, numeric_scale
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- 4. Foreign keys and their deletion behavior. Cascade paths must be reviewed
-- even if direct payment/contract deletion is denied by RLS.
SELECT n.nspname AS schema_name, c.relname AS child_table,
       con.conname AS constraint_name,
       pn.nspname AS parent_schema, parent.relname AS parent_table,
       pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_class parent ON parent.oid = con.confrelid
JOIN pg_namespace pn ON pn.oid = parent.relnamespace
WHERE con.contype = 'f' AND n.nspname = 'public'
ORDER BY child_table, constraint_name;

-- 5. RLS expressions: presence alone is not proof of correct authorization.
SELECT schemaname, tablename, policyname, permissive, roles, cmd,
       qual AS using_expression, with_check AS check_expression
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;

-- 6. API table/column privileges, including accidental access to secret columns.
SELECT table_schema, table_name, grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema IN ('public', 'storage')
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
ORDER BY table_schema, table_name, grantee, privilege_type;

SELECT table_schema, table_name, column_name, grantee, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
ORDER BY table_name, column_name, grantee, privilege_type;

-- 7. Public RPC signatures, owners, definer status and fixed search_path.
-- Obtain/review selected function bodies separately in the authorized schema
-- export before concluding that inactive users or wrong-role callers are denied.
SELECT n.nspname AS schema_name, p.proname AS function_name,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS security_definer,
       (
         SELECT config
         FROM unnest(p.proconfig) AS settings(config)
         WHERE config LIKE 'search_path=%'
         LIMIT 1
       ) AS fixed_search_path
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind = 'f'
ORDER BY function_name, identity_arguments;

SELECT p.oid::regprocedure::text AS function_signature,
       r.rolname AS api_role,
       has_function_privilege(r.oid, p.oid, 'EXECUTE') AS can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN pg_roles r
WHERE n.nspname = 'public' AND p.prokind = 'f'
  AND r.rolname IN ('anon', 'authenticated', 'service_role')
ORDER BY function_signature, api_role;

-- 8. Application/signup guards and audit triggers, excluding internal FK triggers.
SELECT n.nspname AS schema_name, c.relname AS table_name,
       t.tgname AS trigger_name, t.tgenabled AS enabled,
       pn.nspname AS function_schema, p.proname AS function_name
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
JOIN pg_namespace pn ON pn.oid = p.pronamespace
WHERE NOT t.tgisinternal
  AND (n.nspname = 'public' OR (n.nspname = 'auth' AND c.relname = 'users'))
ORDER BY schema_name, table_name, trigger_name;

-- 9. Storage configuration only: never enumerate storage.objects or document URLs.
SELECT id AS bucket_id, public AS public_access, file_size_limit, allowed_mime_types
FROM storage.buckets
ORDER BY id;

ROLLBACK;
