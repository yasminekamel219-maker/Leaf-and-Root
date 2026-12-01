-- Row-level security on EVERY application table (the per-user tables were done in
-- 20261203030000_runtime_role_and_rls). Same model: policies apply while the API's per-request
-- transaction has `app.rls = 'on'` with `app.user_id` set; admin routes and register/login/logout
-- run with it off, behind their own checks. These policies mirror rules the services already
-- enforce, so a bug in one layer is caught by the other.

-- True when RLS is not active for this transaction (admin routes, auth routes, migrations).
CREATE FUNCTION "app_rls_off"() RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT coalesce(current_setting('app.rls', true), '') <> 'on' $$;

-- The request's user id, or NULL for anonymous requests.
CREATE FUNCTION "app_user_id"() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(coalesce(current_setting('app.user_id', true), ''), '')::uuid $$;

-- Users: names are public (community authors), but a user can only change their own row, and
-- accounts are created and removed only outside request RLS (register / no delete route).
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" FORCE ROW LEVEL SECURITY;
CREATE POLICY "User_read" ON "User" FOR SELECT USING (true);
CREATE POLICY "User_update_self" ON "User" FOR UPDATE
  USING ("app_rls_off"() OR "id" = "app_user_id"()) WITH CHECK ("app_rls_off"() OR "id" = "app_user_id"());
CREATE POLICY "User_insert_system" ON "User" FOR INSERT WITH CHECK ("app_rls_off"());
CREATE POLICY "User_delete_system" ON "User" FOR DELETE USING ("app_rls_off"());

-- Community posts and comments: readable by everyone signed in; written only by their author.
ALTER TABLE "Post" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Post" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Post_read" ON "Post" FOR SELECT USING (true);
CREATE POLICY "Post_insert_author" ON "Post" FOR INSERT WITH CHECK ("app_rls_off"() OR "authorId" = "app_user_id"());
CREATE POLICY "Post_update_author" ON "Post" FOR UPDATE
  USING ("app_rls_off"() OR "authorId" = "app_user_id"()) WITH CHECK ("app_rls_off"() OR "authorId" = "app_user_id"());
CREATE POLICY "Post_delete_system" ON "Post" FOR DELETE USING ("app_rls_off"());

ALTER TABLE "Comment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Comment" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Comment_read" ON "Comment" FOR SELECT USING (true);
CREATE POLICY "Comment_insert_author" ON "Comment" FOR INSERT WITH CHECK ("app_rls_off"() OR "authorId" = "app_user_id"());
CREATE POLICY "Comment_update_author" ON "Comment" FOR UPDATE
  USING ("app_rls_off"() OR "authorId" = "app_user_id"()) WITH CHECK ("app_rls_off"() OR "authorId" = "app_user_id"());
CREATE POLICY "Comment_delete_system" ON "Comment" FOR DELETE USING ("app_rls_off"());

-- Likes: counts are public; each user adds and removes only their own like.
ALTER TABLE "PostLike" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PostLike" FORCE ROW LEVEL SECURITY;
CREATE POLICY "PostLike_read" ON "PostLike" FOR SELECT USING (true);
CREATE POLICY "PostLike_insert_own" ON "PostLike" FOR INSERT WITH CHECK ("app_rls_off"() OR "userId" = "app_user_id"());
CREATE POLICY "PostLike_delete_own" ON "PostLike" FOR DELETE USING ("app_rls_off"() OR "userId" = "app_user_id"());

-- Catalogue: anyone may read (carts still show deactivated products as unavailable); only admin
-- routes (RLS off) may write. Product UPDATE keeps USING (true) because checkout locks rows with
-- SELECT ... FOR SHARE, which PostgreSQL checks against UPDATE policies; WITH CHECK still blocks
-- any real update from a user request.
ALTER TABLE "Category" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Category" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Category_read" ON "Category" FOR SELECT USING (true);
CREATE POLICY "Category_insert_admin" ON "Category" FOR INSERT WITH CHECK ("app_rls_off"());
CREATE POLICY "Category_update_admin" ON "Category" FOR UPDATE USING ("app_rls_off"()) WITH CHECK ("app_rls_off"());
CREATE POLICY "Category_delete_admin" ON "Category" FOR DELETE USING ("app_rls_off"());

ALTER TABLE "Product" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Product" FORCE ROW LEVEL SECURITY;
CREATE POLICY "Product_read" ON "Product" FOR SELECT USING (true);
CREATE POLICY "Product_insert_admin" ON "Product" FOR INSERT WITH CHECK ("app_rls_off"());
CREATE POLICY "Product_update_admin" ON "Product" FOR UPDATE USING (true) WITH CHECK ("app_rls_off"());
CREATE POLICY "Product_delete_admin" ON "Product" FOR DELETE USING ("app_rls_off"());

-- Blog: user requests only ever see published posts; only admin routes write.
ALTER TABLE "BlogPost" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BlogPost" FORCE ROW LEVEL SECURITY;
CREATE POLICY "BlogPost_read" ON "BlogPost" FOR SELECT USING ("app_rls_off"() OR "status" = 'PUBLISHED');
CREATE POLICY "BlogPost_insert_admin" ON "BlogPost" FOR INSERT WITH CHECK ("app_rls_off"());
CREATE POLICY "BlogPost_update_admin" ON "BlogPost" FOR UPDATE USING ("app_rls_off"()) WITH CHECK ("app_rls_off"());
CREATE POLICY "BlogPost_delete_admin" ON "BlogPost" FOR DELETE USING ("app_rls_off"());

-- Audit trail: written and read only by admin routes (the runtime role cannot update or delete it).
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog" FORCE ROW LEVEL SECURITY;
CREATE POLICY "AuditLog_admin_read" ON "AuditLog" FOR SELECT USING ("app_rls_off"());
CREATE POLICY "AuditLog_admin_insert" ON "AuditLog" FOR INSERT WITH CHECK ("app_rls_off"());

-- Rate-limit counters are used by the throttler before any request transaction starts.
ALTER TABLE "RateLimitBucket" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RateLimitBucket" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RateLimitBucket_system" ON "RateLimitBucket" USING ("app_rls_off"()) WITH CHECK ("app_rls_off"());

-- Migration ledger: the runtime role has no grant on it; RLS (without FORCE, so the owner running
-- migrations is unaffected) denies every other role by default.
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
