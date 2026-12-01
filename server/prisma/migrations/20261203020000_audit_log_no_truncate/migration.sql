-- The row trigger cannot see TRUNCATE; block it with a statement trigger so the audit trail stays
-- append-only against every DML path.
CREATE TRIGGER "AuditLog_no_truncate"
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION "audit_log_is_append_only"();
