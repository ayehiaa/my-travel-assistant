-- =====================================================================================
-- Sojourn — Portfolio watchlist (run once)
-- Paste this whole script into Supabase → SQL Editor → New query → Run.
--
-- Contains: 20261206_watchlist.sql
--   * portfolio_settings.watchlist text[] (default empty, max 15 tickers)
-- Requires: supabase/apply_screening_settings.sql — checked below.
-- Safe to re-run. Runs in ONE transaction: if any statement fails, nothing is changed.
-- =====================================================================================

begin;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'portfolio_settings' and column_name = 'screening_settings'
  ) then
    raise exception 'Screening settings not applied yet — run supabase/apply_screening_settings.sql first';
  end if;
end $$;

-- Portfolio watchlist: stocks the analysis agents assess on every run (max 15 tickers).
alter table public.portfolio_settings
  add column if not exists watchlist text[] not null default '{}';

comment on column public.portfolio_settings.watchlist is
  'Tickers the user wants researched on every analysis run, even when not held (upper-case, max 15).';

alter table public.portfolio_settings drop constraint if exists portfolio_settings_watchlist_check;
alter table public.portfolio_settings
  add constraint portfolio_settings_watchlist_check check (cardinality(watchlist) <= 15);

commit;

-- Verify (optional) — expect one row: watchlist | ARRAY
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'portfolio_settings' and column_name = 'watchlist';
