-- Some facility numbers of the source reach nobody: the country's code stands twice, the area's is missing or another's,
-- or the number is only filled in. The list in use gets the numbers the import gives now (facilityPhone in
-- tools/reference-import), entry by entry, so what BNPB changed on the desk stays. The change log names it an import.
WITH checked ("name", "phone", "mended") AS (VALUES
  ('RS EMC Alam Sutera', '+6229779999', '+622129779999'),
  ('Polisi Sektor Kramat Jati', '+6287798145', '+622187798145'),
  ('RSI Sultan Agung Semarang', '+6246580019', '+62246580019'),
  ('Rumah Sakit Bethesda Lempuyangwangi', '+6274588002', '+62274588002'),
  ('PUSKESMAS Pembantu Wangkung', '+6271740830', '+62271740830'),
  ('Polsek Watulimo', '+623550551110', '+62355551110'),
  ('RSUD Wangaya', '+623611222487', '+62361222487'),
  ('RS HERMINA JATINEGARA', '+622118191223', '+62218191223'),
  ('RS Hermina Jatinegara', '+622118191223', '+62218191223'),
  ('RS Islam Unisma', '+62210500016', NULL),
  ('Rumah Sakit Firdaus', '+6221440011', NULL),
  ('Puskesmas Pembantu Sindang Sari', '+6225183651475', NULL),
  ('RSUD Bhakti Dharma Husada', '+62822745456', NULL),
  ('Rumah Sakit Adi Husada Undaan Wetan', '+62822296600', NULL),
  ('Puskesmas Tambora', '+62373000000', NULL),
  ('Rumah Sakit Umum Khalishah Palimanan', '+628123456789', NULL),
  ('Puskesmas Matanga', '+62812345678912', NULL),
  ('Rumah Sakit Mata Cicendo', '+622042317350', NULL),
  ('Polsek Paringin', '+62605399955', NULL),
  ('Puskesmas Tembilahan Kota', '+621711002018', NULL),
  ('Polsek Palang', '+621814015080', NULL),
  ('Puskesmas Rawat Inap Sidomulyo', '+62542733573', NULL),
  ('RSUD Dr Muhammad Zein', '+6275221428', NULL),
  ('Puskesmas KONI', '+6274421039', NULL),
  ('RSUD Muara Beliti', '+62711519211', NULL),
  ('Polres Kota Bengkulu', '+6276321176', NULL),
  ('Rumah Sakit Permata Bunda', '+62617362777', NULL),
  ('Bhayangkara', '+62911349768', NULL),
  ('Puskesmas Ujungberung Indah', '+62233510047', NULL),
  ('Rumah Sakit Cakra Husada Klaten', '+62342554780', NULL),
  ('RST Dr. Soedjono', '+62287381101', NULL),
  ('PUSKESMAS Grabag 01', '+622753141114', NULL),
  ('Rumah Sakit Mitra Keluarga Waru', '+62370673666', NULL),
  ('Puskesmas Karangjati', '+62352661024', NULL),
  ('Puskesmas Temayang', '+62343741118', NULL),
  ('Rumah Sakit TNI-AD Singaraja', '+62361246358', NULL),
  ('RSUD Larantuka', '+62370631280', NULL),
  ('Promedika Hospital', '+62318550138', NULL),
  ('Satuan Polisi Pamong Praja Balikpapan', '+624318804800', NULL),
  ('Polsek Sebulu', '+62542661406', NULL),
  ('Polsek Tompaso', '+62433176678', NULL),
  ('Klinik Prima Husada', '+62254391688', NULL),
  ('Polres Barru', '+62411371002', NULL),
  ('PT VALE Hospital', '+62215249100', NULL),
  ('Puskesmas Wamena Kota', '+62901321118', NULL)
), listed AS (
  SELECT entry, n, checked."phone" IS NOT NULL AS known, checked."mended"
  FROM "reference_file" AS file
  CROSS JOIN jsonb_array_elements(file."body" -> 'fasilitas') WITH ORDINALITY AS one (entry, n)
  LEFT JOIN checked ON checked."name" = entry ->> 3 AND checked."phone" = entry ->> 4
  WHERE file."name" = 'facilityNumbers'
), mended AS (
  SELECT jsonb_agg(
    CASE
      WHEN known THEN jsonb_set(entry, '{4}', to_jsonb("mended"))
      WHEN (entry ->> 1)::float > 1 AND (entry ->> 1)::float < 4.5 AND (entry ->> 2)::float > 97
        AND (entry ->> 2)::float < 100.5 AND length(entry ->> 4) <= 13 THEN entry
      ELSE jsonb_set(entry, '{4}', to_jsonb(regexp_replace(entry ->> 4, '^\+62620?(\d{8,})$', '+62\1')))
    END ORDER BY n
  ) AS places
  FROM listed WHERE NOT known OR "mended" IS NOT NULL
), changed AS (
  UPDATE "reference_file" SET "body" = jsonb_set("body", '{fasilitas}', places),
    "checksum" = encode(sha256(convert_to(places::text, 'UTF8')), 'hex'), "imported_at" = now()
  FROM mended WHERE "name" = 'facilityNumbers' AND "body" -> 'fasilitas' <> places
  RETURNING "name"
)
INSERT INTO "reference_change" ("name", "change", "at") SELECT "name", 'imported', now() FROM changed;
