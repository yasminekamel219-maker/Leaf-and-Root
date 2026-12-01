-- Least-privilege runtime role + row-level security for per-user data.
--
-- 1. `leaf_root_runtime` is a NOLOGIN group role holding exactly what the API needs: DML on the
--    application tables, read+insert only on the audit trail, nothing on the migration ledger, no
--    DDL, no TRUNCATE. Deployments create a LOGIN role (e.g. via the Neon console/API) and
--    `GRANT leaf_root_runtime TO <login role>`; migrations keep running as the database owner.
-- 2. Row-level security on every table that holds one user's private data. Policies are enforced
--    whenever the API runs a request inside its per-request transaction, which sets
--    `app.rls = 'on'` and `app.user_id` with SET LOCAL semantics (see prisma/request-context.ts).
--    Outside that (authentication guards, admin routes, migrations) `app.rls` is unset and the
--    application's own checks apply, as before. Superusers always bypass RLS.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'leaf_root_runtime') THEN
    CREATE ROLE leaf_root_runtime NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO leaf_root_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO leaf_root_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO leaf_root_runtime;
REVOKE ALL ON TABLE "_prisma_migrations" FROM leaf_root_runtime;
REVOKE UPDATE, DELETE ON TABLE "AuditLog" FROM leaf_root_runtime;

-- Owner's (= migration role's) future tables get the same DML grants; review them in each migration.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO leaf_root_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO leaf_root_runtime;

-- True when RLS is not active for this transaction, or when `owner` is the request's user.
CREATE FUNCTION "app_rls_allows"(owner uuid) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$
    SELECT coalesce(current_setting('app.rls', true), '') <> 'on'
        OR owner::text = coalesce(current_setting('app.user_id', true), '')
  $$;

-- Directly owned tables.
ALTER TABLE "Plant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Plant" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Plant_owner" ON "Plant"
  USING ("app_rls_allows"("userId")) WITH CHECK ("app_rls_allows"("userId"));

ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Session_owner" ON "Session"
  USING ("app_rls_allows"("userId")) WITH CHECK ("app_rls_allows"("userId"));

ALTER TABLE "CartItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CartItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY "CartItem_owner" ON "CartItem"
  USING ("app_rls_allows"("userId")) WITH CHECK ("app_rls_allows"("userId"));

ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Order" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Order_owner" ON "Order"
  USING ("app_rls_allows"("userId")) WITH CHECK ("app_rls_allows"("userId"));

-- Notifications are created for OTHER users (e.g. "X commented on your post"), so inserts are open;
-- reading, marking read and deleting stay owner-only.
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Notification_owner_read" ON "Notification" FOR SELECT USING ("app_rls_allows"("userId"));
CREATE POLICY "Notification_owner_update" ON "Notification" FOR UPDATE
  USING ("app_rls_allows"("userId")) WITH CHECK ("app_rls_allows"("userId"));
CREATE POLICY "Notification_owner_delete" ON "Notification" FOR DELETE USING ("app_rls_allows"("userId"));
CREATE POLICY "Notification_insert" ON "Notification" FOR INSERT WITH CHECK (true);

-- Owned through a parent row (the parent's own policy applies inside the sub-select too).
ALTER TABLE "CareTask" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CareTask" FORCE ROW LEVEL SECURITY;
CREATE POLICY "CareTask_owner" ON "CareTask"
  USING (EXISTS (SELECT 1 FROM "Plant" p WHERE p."id" = "CareTask"."plantId" AND "app_rls_allows"(p."userId")))
  WITH CHECK (EXISTS (SELECT 1 FROM "Plant" p WHERE p."id" = "CareTask"."plantId" AND "app_rls_allows"(p."userId")));

ALTER TABLE "OrderItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY "OrderItem_owner" ON "OrderItem"
  USING (EXISTS (SELECT 1 FROM "Order" o WHERE o."id" = "OrderItem"."orderId" AND "app_rls_allows"(o."userId")))
  WITH CHECK (EXISTS (SELECT 1 FROM "Order" o WHERE o."id" = "OrderItem"."orderId" AND "app_rls_allows"(o."userId")));
