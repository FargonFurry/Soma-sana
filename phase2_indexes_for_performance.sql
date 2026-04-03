-- Phase 2/7: Performance indexes for core queries

-- Dashboard trend chart queries performance by user + created_at
create index if not exists idx_performance_user_created_at
  on public.performance (user_id, created_at);

-- Flashcard review queries due cards by user + next_review
create index if not exists idx_flashcards_user_next_review
  on public.flashcards (user_id, next_review);

-- Activity feed queries by user + created_at
create index if not exists idx_activity_feed_user_created_at
  on public.activity_feed (user_id, created_at);

