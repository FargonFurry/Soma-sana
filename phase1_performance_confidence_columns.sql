-- Phase 1: store confidence + timing analytics
alter table public.performance
  add column if not exists confidence jsonb,
  add column if not exists question_times_ms jsonb,
  add column if not exists skipped_questions jsonb;

