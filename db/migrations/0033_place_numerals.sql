-- The place source writes the numerals of a name as words, "Aron Geulumpang Vii", "Iv Koto Mudiek": here they get their
-- capitals, by the same rule as an import does (placeName in src/domain/placeText.ts). The words a place is searched by
-- are in small letters and stay. A report keeps the name it was sent with.
UPDATE "place_village" SET "name" = (
  SELECT string_agg(CASE WHEN word ~* '^(?=[ivx]{2})x{0,3}(ix|iv|v?i{0,3})$' THEN upper(word) ELSE word END, '' ORDER BY n)
  FROM regexp_split_to_table("name", '\y') WITH ORDINALITY AS part (word, n)
) WHERE "name" ~* '\y(?=[ivx]{2})x{0,3}(ix|iv|v?i{0,3})\y';--> statement-breakpoint
UPDATE "place_village" SET "district_name" = (
  SELECT string_agg(CASE WHEN word ~* '^(?=[ivx]{2})x{0,3}(ix|iv|v?i{0,3})$' THEN upper(word) ELSE word END, '' ORDER BY n)
  FROM regexp_split_to_table("district_name", '\y') WITH ORDINALITY AS part (word, n)
) WHERE "district_name" ~* '\y(?=[ivx]{2})x{0,3}(ix|iv|v?i{0,3})\y';--> statement-breakpoint
UPDATE "place_district" SET "name" = (
  SELECT string_agg(CASE WHEN word ~* '^(?=[ivx]{2})x{0,3}(ix|iv|v?i{0,3})$' THEN upper(word) ELSE word END, '' ORDER BY n)
  FROM regexp_split_to_table("name", '\y') WITH ORDINALITY AS part (word, n)
) WHERE "name" ~* '\y(?=[ivx]{2})x{0,3}(ix|iv|v?i{0,3})\y';
