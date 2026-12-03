-- The officers' desks that are open hear of a change the moment it is committed (LISTEN desk): which ticket, the
-- revision it is now at, and whose areas it is in. Nothing of the report itself.
CREATE FUNCTION ticket_tells_desk() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('desk', json_build_object(
    'ticket', NEW.ticket_number,
    'revision', NEW.revision,
    'areas', CASE
      WHEN TG_OP = 'UPDATE' THEN json_build_array(OLD.assigned_area, NEW.assigned_area)
      ELSE json_build_array(NEW.assigned_area) END)::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "ticket_sent_tells_desk" AFTER INSERT ON "ticket" FOR EACH ROW EXECUTE FUNCTION ticket_tells_desk();
--> statement-breakpoint
CREATE TRIGGER "ticket_changed_tells_desk" AFTER UPDATE ON "ticket" FOR EACH ROW
  WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION ticket_tells_desk();
--> statement-breakpoint
-- What the desk's menu counts beside the tickets.
CREATE FUNCTION count_tells_desk() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('desk', json_build_object(
    'ticket', NULL, 'revision', NULL, 'areas', json_build_array(NEW.regency_code))::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "missing_person_tells_desk" AFTER INSERT OR UPDATE OF "status" ON "missing_person" FOR EACH ROW EXECUTE FUNCTION count_tells_desk();
--> statement-breakpoint
CREATE TRIGGER "case_file_tells_desk" AFTER INSERT OR UPDATE OF "status" ON "case_file" FOR EACH ROW EXECUTE FUNCTION count_tells_desk();
