-- AII Crating Production Tracker — starting lists (employees, materials and their categories)
-- These are the lists the original app shipped with. Run in Supabase: SQL Editor → New query → Run.
-- Safe to run more than once: anything that already exists is left alone.

insert into public.descriptions (name, sort_order) values
  ('FOR FENCES AND GATE', 1),
  ('FOR SMALL ITEMS', 2),
  ('CRATING', 3),
  ('FOR DISTRIBUTION', 4),
  ('4'' SKIDS', 5),
  ('5'' SKIDS', 6),
  ('FOR 72" GATE SHOP SKID', 7),
  ('FOR 80" GATE SHOP SKID', 8),
  ('FOR STOCK GATE', 9),
  ('MISC', 10)
on conflict (name) do nothing;

insert into public.materials (name, description, sort_order) values
  ('4'' NEW', 'FOR FENCES AND GATE', 1),
  ('5'' NEW', 'FOR FENCES AND GATE', 2),
  ('6'' NEW', 'FOR FENCES AND GATE', 3),
  ('4'' REPAIR', 'FOR FENCES AND GATE', 4),
  ('5'' REPAIR', 'FOR FENCES AND GATE', 5),
  ('6'' REPAIR', 'FOR FENCES AND GATE', 6),
  ('ECONOMIC REPAIR', 'FOR SMALL ITEMS', 7),
  ('2 X 4 X 36" DADO', 'CRATING', 8),
  ('1 X 6 X 58"', 'CRATING', 9),
  ('1 X 6 X 70"', 'CRATING', 10),
  ('2 X 4 X 48" DADO', 'FOR DISTRIBUTION', 11),
  ('2 X 4 X 24" DADO', 'FOR DISTRIBUTION', 12),
  ('2 X 3 X 53-1/2"', '4'' SKIDS', 13),
  ('2 X 3 X 57-1/2" DADO', '4'' SKIDS', 14),
  ('2 X 3 X 65-1/2"', '4'' SKIDS', 15),
  ('2 X 3 X 69-1/2" DADO', '5'' SKIDS', 16),
  ('2 X 3 X 42"', 'FOR 72" GATE SHOP SKID', 17),
  ('2 X 4 X 45" DADO', 'FOR 80" GATE SHOP SKID', 18),
  ('GATE SHOP SKID 72"', 'FOR STOCK GATE', 19),
  ('GATE SHOP SKIDS 80"', 'FOR STOCK GATE', 20)
on conflict (name) do nothing;

insert into public.employees (name) values
  ('ANTONIO'), ('ARTURO'), ('BENNY'), ('DAVID'), ('GABRIEL'), ('GUZMAN'), ('JAIRO'),
  ('JENDY'), ('JOSE'), ('JOSE LUIS'), ('JUAN'), ('NICOLAS'), ('PABLO'), ('VALENTIN')
on conflict (name) do nothing;
