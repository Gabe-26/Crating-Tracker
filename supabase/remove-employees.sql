-- Run once in the Supabase SQL Editor BEFORE deploying the app version without employees.
--
-- The app no longer records who logged an entry (December 2026). New entries and closed work
-- orders are saved with an empty employee list. The names already stored on past entries and
-- work orders, and the employees table itself, are left exactly as they are.

-- Entries used to require at least one employee; allow none.
alter table public.entries drop constraint if exists entries_employees_check;
alter table public.entries alter column employees set default '{}';
