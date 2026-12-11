-- AII Crating Production Tracker — Supabase database setup
-- Run once, on a fresh project, in the Supabase dashboard: SQL Editor → New query → paste → Run.
--
-- Access model: the app's passcode is the password of one shared Supabase user (the "shop login",
-- created under Authentication → Users). Only that kind of signed-in, non-anonymous user can read
-- or write. The public key on its own, or an anonymous sign-in, can read nothing. In Authentication
-- settings, "Allow new users to sign up" and "Allow anonymous sign-ins" must both be off.

------------------------------------------------------------------------------------------------
-- Tables
------------------------------------------------------------------------------------------------

-- Material categories ("CRATING", "4' SKIDS", "MISC", ...). sort_order keeps the order they're
-- shown in on the Entry form. kind says whether its materials are cut material or skids: the app
-- counts the two separately (see material-kinds.sql).
create table public.descriptions (
  name       text primary key,
  sort_order integer not null default 0,
  kind       text not null default 'cut' check (kind in ('cut', 'skid'))
);

create table public.materials (
  name                text primary key,
  description         text not null references public.descriptions(name) on update cascade,
  requires_work_order boolean not null default false,  -- hidden from the Entry form; logged via Work Orders
  sort_order          integer not null default 0
);

-- No longer used by the app (December 2026, see remove-employees.sql). Kept so past names aren't lost.
create table public.employees (
  name       text primary key,
  created_at timestamptz not null default now()
);

-- One row per production entry. material/description are stored as text (not foreign keys) on
-- purpose: past entries keep their names when a material is removed. employees is no longer filled
-- in by the app (new entries get '{}'); older entries keep the names they were logged with.
create table public.entries (
  id          text primary key default gen_random_uuid()::text,
  date        date,  -- null only for old imported rows whose date couldn't be read
  employees   text[] not null default '{}',
  material    text not null,
  description text not null default '',
  qty         integer not null check (qty > 0),
  created_at  timestamptz not null default now()
);
create index entries_date_idx on public.entries (date);

-- Bill of components for a material that's built through Work Orders.
create table public.recipe_components (
  id               bigint generated always as identity primary key,
  material         text not null references public.materials(name) on update cascade on delete cascade,
  item_code        text not null,
  item_description text not null default '',
  uom              text not null default '',
  qty_per_unit     numeric not null check (qty_per_unit > 0),
  created_at       timestamptz not null default now()
);
create index recipe_components_material_idx on public.recipe_components (material);

-- Ticket numbers (000001, 000002, ...) come from this sequence, so two devices can never get the
-- same number. The data migration moves it past the highest existing ticket.
create sequence public.work_order_ticket_seq;

create table public.work_orders (
  id               text primary key default gen_random_uuid()::text,
  ticket_no        text not null unique
                     default lpad(nextval('public.work_order_ticket_seq')::text, 6, '0'),
  item_code        text not null,
  description      text not null default '',
  qty              integer not null check (qty > 0),
  employees        text[] not null default '{}',  -- filled in at close-out
  work_ticket_date date not null,
  start_date       date,
  due_date         date,                          -- filled in at close-out
  components       jsonb not null default '[]',   -- snapshot: [{itemCode, itemDescription, uom, qtyActual}]
  status           text not null default 'open' check (status in ('open', 'closed')),
  created_at       date not null default current_date,
  close_date       date,
  closed_entry_id  text references public.entries(id) on delete set null
);

------------------------------------------------------------------------------------------------
-- Operations that must happen all-or-nothing
------------------------------------------------------------------------------------------------

-- Closes an open work order and logs its production entry in one step. Refuses if another device
-- already closed or deleted it, so a ticket can never be logged twice. p_close_date is passed in by
-- the app so it's the shop's local date, not the server's (UTC) date.
create function public.close_work_order(
  p_id         text,
  p_qty        integer,
  p_employees  text[],
  p_due_date   date,
  p_close_date date
) returns public.work_orders
language plpgsql
set search_path = ''
as $$
declare
  wo       public.work_orders;
  entry_id text;
begin
  select * into wo from public.work_orders where id = p_id for update;
  if not found then
    raise exception 'This work order was deleted on another device.';
  end if;
  if wo.status <> 'open' then
    raise exception 'Work Order #% was already closed on another device.', wo.ticket_no;
  end if;

  insert into public.entries (date, employees, material, description, qty)
  values (
    p_close_date, p_employees, wo.item_code,
    coalesce((select m.description from public.materials m where m.name = wo.item_code),
             nullif(wo.description, ''), ''),
    p_qty
  )
  returning id into entry_id;

  update public.work_orders
     set status = 'closed', qty = p_qty, employees = p_employees, due_date = p_due_date,
         close_date = p_close_date, closed_entry_id = entry_id
   where id = p_id
  returning * into wo;

  return wo;
end;
$$;

-- Moves every entry from one employee name to another (for fixing typos/duplicates) and removes
-- the old name from the employee list. Returns how many entries changed.
create function public.merge_employee(p_source text, p_target text)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  changed integer;
begin
  if p_source = p_target then
    return 0;
  end if;

  update public.entries
     set employees = case
                       when p_target = any(employees) then array_remove(employees, p_source)
                       else array_replace(employees, p_source, p_target)
                     end
   where p_source = any(employees);
  get diagnostics changed = row_count;

  insert into public.employees (name) values (p_target) on conflict do nothing;
  delete from public.employees where name = p_source;

  return changed;
end;
$$;

------------------------------------------------------------------------------------------------
-- Access: the shop login only
------------------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['descriptions', 'materials', 'employees', 'entries',
                           'recipe_components', 'work_orders']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "Shop login has full access" on public.%I
         for all to authenticated
         using ((select auth.jwt() ->> ''is_anonymous'')::boolean is not true)
         with check ((select auth.jwt() ->> ''is_anonymous'')::boolean is not true)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

grant usage on sequence public.work_order_ticket_seq to authenticated;

revoke execute on function public.close_work_order(text, integer, text[], date, date) from public, anon;
revoke execute on function public.merge_employee(text, text) from public, anon;
grant  execute on function public.close_work_order(text, integer, text[], date, date) to authenticated;
grant  execute on function public.merge_employee(text, text) to authenticated;

------------------------------------------------------------------------------------------------
-- Live sync: changes made on one device show up on every other open device
------------------------------------------------------------------------------------------------

alter publication supabase_realtime add table
  public.descriptions, public.materials, public.employees, public.entries,
  public.recipe_components, public.work_orders;
