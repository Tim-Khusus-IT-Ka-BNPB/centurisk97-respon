-- Place search finds typed words in villages through an index of their three-letter pieces, not by reading them all.
-- pg_trgm is trusted, so the database's owner may add it. Reads go on while the index is built; only a place import
-- waits for it, a fraction of a second for the country's 84,000 villages.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX "place_village_search" ON "place_village" USING gin ("search_text" gin_trgm_ops);