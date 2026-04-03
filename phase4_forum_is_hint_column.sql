-- Phase 4: Forums hint-only enforcement column
-- Some builds expect `forum_posts.is_hint` to exist.
alter table public.forum_posts
  add column if not exists is_hint boolean not null default false;

