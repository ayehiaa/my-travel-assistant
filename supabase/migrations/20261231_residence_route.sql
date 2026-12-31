-- Long-term days-abroad window on the dashboard: 3-year (270 days) or
-- 5-year (450 days) route. Default 5.
alter table public.user_roles
  add column if not exists residence_route_years smallint not null default 5;

alter table public.user_roles drop constraint if exists user_roles_residence_route_years_check;
alter table public.user_roles
  add constraint user_roles_residence_route_years_check check (residence_route_years in (3, 5));
