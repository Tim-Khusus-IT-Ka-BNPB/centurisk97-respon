-- A follow-up file is kept by the regency BPBD its report is given to: files opened before a give moved them go with it.
UPDATE "case_file" f SET "regency_code" = t."assigned_area" FROM "ticket" t
  WHERE t."ticket_number" = f."ticket_number" AND length(t."assigned_area") = 5 AND f."regency_code" <> t."assigned_area";
