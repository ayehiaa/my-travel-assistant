-- =====================================================================================
-- Sojourn — Screening settings + My Assistant + Portfolio watchlist (combined, run once)
-- Paste this whole script into Supabase → SQL Editor → New query → Run.
--
-- Replaces running these three in order:
--   apply_screening_settings.sql  (specs/030) portfolio_settings.screening_settings + audit action
--   apply_my_assistant.sql        (specs/033) assistant_conversations / assistant_messages (owner-only RLS)
--   apply_watchlist.sql           portfolio_settings.watchlist (max 15 tickers)
--
-- Requires: supabase/apply_all_pending_2026-11-22.sql — checked below.
-- Safe to re-run (also if you already ran some of the three): every change is IF NOT EXISTS / drop-and-recreate.
-- Runs in ONE transaction: if any statement fails, nothing is changed.
-- =====================================================================================

begin;

-- ════════════════════════ Part 1 — Screening settings ════════════════════════
-- 0. Pre-checks: stop with a clear message if the earlier combined script was never applied.
do $$
begin
  if to_regclass('public.portfolio_settings') is null or to_regclass('public.audit_log') is null then
    raise exception 'Missing portfolio_settings / audit_log — apply the earlier portfolio migrations first';
  end if;
  if to_regclass('public.health_programme_imports') is null
     or to_regclass('public.health_meal_plans') is null then
    raise exception 'apply_all_pending_2026-11-22.sql not applied yet — run supabase/apply_all_pending_2026-11-22.sql first';
  end if;
end $$;

-- ── 1. Screening settings column ─────────────────────────────────────────────
alter table public.portfolio_settings
  add column if not exists screening_settings jsonb;

comment on column public.portfolio_settings.screening_settings is
  'Per-user screening settings (specs/030): {islamic_enabled, business_screen, financial_screen, stocks_only}. '
  'NULL or a missing key = ON (full Islamic screening + individual stocks only).';

-- Only an object (or NULL) is accepted; the app validates the keys with Zod.
alter table public.portfolio_settings drop constraint if exists portfolio_settings_screening_settings_check;
alter table public.portfolio_settings
  add constraint portfolio_settings_screening_settings_check
  check (screening_settings is null or jsonb_typeof(screening_settings) = 'object');

-- ── 2. audit_log.action: + screening_settings_updated (FULL list) ────────────
alter table public.audit_log drop constraint if exists audit_log_action_check;

alter table public.audit_log
  add constraint audit_log_action_check check (action in (
    'created',
    'updated',
    'deleted',
    'assistant_invited',
    'assistant_deactivated',
    'assistant_unlinked',
    'expense_created',
    'expense_updated',
    'expense_deleted',
    'expense_reclaimed',
    'expense_unreclaimed',
    'holding_created',
    'holding_updated',
    'holding_deleted',
    'portfolio_settings_updated',
    'run_triggered',
    'alpaca_credentials_connected',
    'alpaca_credentials_disconnected',
    'alpaca_executed',
    'alpaca_synced',
    'alpaca_safeguards_applied',
    'trading_paused',
    'trading_resumed',
    'risk_limits_updated',
    'recommendation_approved',
    'recommendation_rejected',
    'autopilot_mode_changed',
    'notification_test_sent',
    'ai_key_connected',
    'ai_key_disconnected',
    'user_plan_changed',
    'user_features_changed',
    'customer_invited',
    'customer_invitation_revoked',
    'health_consent_given',
    'health_programme_activated',
    'health_adjustment_accepted',
    'health_adjustment_declined',
    'health_programme_imported',
    'health_programme_updated',
    'health_data_exported',
    'health_data_deleted',
    'screening_settings_updated'
  )) not valid;

-- ════════════════════════ Part 2 — My Assistant ════════════════════════
create table if not exists public.assistant_conversations (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  title          text not null default 'New chat',
  areas          text[] not null default '{}',
  total_cost_usd numeric(12,6) not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint assistant_conversations_title_check check (char_length(title) between 1 and 120),
  constraint assistant_conversations_areas_check check (areas <@ array['travel','expenses','lifestyle','trading']::text[]),
  constraint assistant_conversations_cost_check check (total_cost_usd >= 0)
);
create index if not exists assistant_conversations_user_updated_idx
  on public.assistant_conversations (user_id, updated_at desc);

create table if not exists public.assistant_messages (
  id              uuid primary key default gen_random_uuid(),
  seq             bigint generated always as identity,
  conversation_id uuid not null references public.assistant_conversations(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  role            text not null,
  content         jsonb not null,
  text_preview    text,
  usage           jsonb,
  created_at      timestamptz not null default now(),
  constraint assistant_messages_role_check check (role in ('user', 'assistant')),
  constraint assistant_messages_content_check check (jsonb_typeof(content) = 'array'),
  constraint assistant_messages_preview_check check (text_preview is null or char_length(text_preview) <= 400)
);
create index if not exists assistant_messages_conversation_seq_idx on public.assistant_messages (conversation_id, seq);
create index if not exists assistant_messages_user_created_idx on public.assistant_messages (user_id, created_at desc);

-- Append-only: block every UPDATE of a message (also for the service role).
create or replace function public.assistant_messages_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'assistant_messages is append-only';
end $$;

drop trigger if exists assistant_messages_no_update on public.assistant_messages;
create trigger assistant_messages_no_update
  before update on public.assistant_messages
  for each row execute function public.assistant_messages_append_only();

alter table public.assistant_conversations enable row level security;
alter table public.assistant_messages enable row level security;

drop policy if exists "Owner select" on public.assistant_conversations;
drop policy if exists "Owner insert" on public.assistant_conversations;
drop policy if exists "Owner update" on public.assistant_conversations;
drop policy if exists "Owner delete" on public.assistant_conversations;
create policy "Owner select" on public.assistant_conversations for select to authenticated
  using (user_id = auth.uid());
create policy "Owner insert" on public.assistant_conversations for insert to authenticated
  with check (user_id = auth.uid());
create policy "Owner update" on public.assistant_conversations for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Owner delete" on public.assistant_conversations for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "Owner select" on public.assistant_messages;
drop policy if exists "Owner insert" on public.assistant_messages;
create policy "Owner select" on public.assistant_messages for select to authenticated
  using (user_id = auth.uid());
create policy "Owner insert" on public.assistant_messages for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.assistant_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

-- ════════════════════════ Part 3 — Portfolio watchlist ════════════════════════
-- Portfolio watchlist: stocks the analysis agents assess on every run (max 15 tickers).
alter table public.portfolio_settings
  add column if not exists watchlist text[] not null default '{}';

comment on column public.portfolio_settings.watchlist is
  'Tickers the user wants researched on every analysis run, even when not held (upper-case, max 15).';

alter table public.portfolio_settings drop constraint if exists portfolio_settings_watchlist_check;
alter table public.portfolio_settings
  add constraint portfolio_settings_watchlist_check check (cardinality(watchlist) <= 15);

commit;

-- Verify (optional) — expect every column to be true.
select
  exists (select 1 from information_schema.columns where table_schema = 'public'
          and table_name = 'portfolio_settings' and column_name = 'screening_settings') as screening_settings_column,
  (select pg_get_constraintdef(oid) like '%screening_settings_updated%'
     from pg_constraint where conname = 'audit_log_action_check')                     as audit_action_allowed,
  (select relrowsecurity from pg_class where oid = 'public.assistant_conversations'::regclass) as conversations_rls,
  (select relrowsecurity from pg_class where oid = 'public.assistant_messages'::regclass)      as messages_rls,
  exists (select 1 from pg_trigger where tgname = 'assistant_messages_no_update')             as append_only_trigger,
  exists (select 1 from information_schema.columns where table_schema = 'public'
          and table_name = 'portfolio_settings' and column_name = 'watchlist')                as watchlist_column;
