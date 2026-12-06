-- Portfolio watchlist: stocks the analysis agents assess on every run (max 15 tickers).
alter table public.portfolio_settings
  add column if not exists watchlist text[] not null default '{}';

comment on column public.portfolio_settings.watchlist is
  'Tickers the user wants researched on every analysis run, even when not held (upper-case, max 15).';

alter table public.portfolio_settings drop constraint if exists portfolio_settings_watchlist_check;
alter table public.portfolio_settings
  add constraint portfolio_settings_watchlist_check check (cardinality(watchlist) <= 15);
