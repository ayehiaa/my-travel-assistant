-- Allow up to 6 flights per trip (was 3).
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.trip_legs'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%leg_order%'
  loop
    execute format('alter table public.trip_legs drop constraint %I', c);
  end loop;
end $$;

alter table public.trip_legs
  add constraint trip_legs_leg_order_check check (leg_order between 1 and 6);
