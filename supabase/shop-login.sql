-- Switch database access from "any signed-in device" (including anonymous sign-ins) to
-- "the shared shop login only". Run once in Supabase: SQL Editor → New query → Run.
-- supabase/schema.sql already contains the result, for setting up a new project from scratch.

do $$
declare
  t text;
begin
  foreach t in array array['descriptions', 'materials', 'employees', 'entries',
                           'recipe_components', 'work_orders']
  loop
    execute format('drop policy if exists "Signed-in devices have full access" on public.%I', t);
    execute format('drop policy if exists "Shop login has full access" on public.%I', t);
    execute format(
      'create policy "Shop login has full access" on public.%I
         for all to authenticated
         using ((select auth.jwt() ->> ''is_anonymous'')::boolean is not true)
         with check ((select auth.jwt() ->> ''is_anonymous'')::boolean is not true)', t);
  end loop;
end;
$$;
