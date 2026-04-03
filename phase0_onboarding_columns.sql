-- Phase 0: onboarding quiz persistence
-- Adds columns to `profiles` used by the onboarding quiz + instant diagnosis.

alter table public.profiles
  add column if not exists grade_level integer,
  add column if not exists subjects_json jsonb,
  add column if not exists weak_areas_json jsonb,
  add column if not exists main_weakness text,
  add column if not exists recommended_session_minutes integer;

