-- Achievement badges
CREATE TABLE IF NOT EXISTS public.user_badges (
  user_id uuid NOT NULL,
  badge_id text NOT NULL,
  earned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, badge_id)
);

-- Optional lightweight notifications
CREATE TABLE IF NOT EXISTS public.in_app_notifications (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL,
  type text NOT NULL DEFAULT 'info',
  title text,
  message text,
  metadata_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
