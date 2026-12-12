-- Least-privilege application role (ADR-021 item 2, docs/data-model.md#database-roles).
-- Runs as the owner role; the role itself is created outside migrations (scripts/dev.sh, the chart).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chatlab_app') THEN
    RAISE EXCEPTION 'role chatlab_app does not exist: create it (./scripts/dev.sh up postgres) before migrating';
  END IF;
END
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO chatlab_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO chatlab_app;--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO chatlab_app;--> statement-breakpoint
-- Audit is append-only for the application: no UPDATE, no DELETE (TRUNCATE is never granted).
REVOKE UPDATE, DELETE ON "audit_entry" FROM chatlab_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO chatlab_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO chatlab_app;
