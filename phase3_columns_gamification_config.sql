-- Phase 3: Gamification + personalization config columns

-- user_stats
alter table public.user_stats
  add column if not exists streak_freezes integer not null default 0,
  add column if not exists weekly_xp integer not null default 0,
  add column if not exists weekly_xp_week_start date,
  add column if not exists total_xp_week_start integer;

-- profiles
alter table public.profiles
  add column if not exists preferred_ai_provider text,
  add column if not exists background_url text,
  add column if not exists openai_key_encoded text,
  add column if not exists claude_key_encoded text,
  add column if not exists gemini_key_encoded text,
  add column if not exists deepseek_key_encoded text,
  add column if not exists grok_key_encoded text;

