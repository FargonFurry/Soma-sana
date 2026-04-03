-- Phase 3: spirit animal column for personality/motivation
alter table public.profiles
  add column if not exists spirit_animal text;

