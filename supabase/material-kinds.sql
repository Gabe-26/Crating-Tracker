-- Run once in the Supabase SQL Editor BEFORE deploying the app version that separates cut material
-- from skids (December 2026).
--
-- Each description (category) is either cut material or skids. Every description starts as cut
-- material; switch the skid ones on the Manage tab ("Cut material or skids"). Nothing else changes.

alter table public.descriptions
  add column if not exists kind text not null default 'cut' check (kind in ('cut', 'skid'));
