-- Paper repository columns
ALTER TABLE public.papers ADD COLUMN IF NOT EXISTS is_public boolean DEFAULT false;
ALTER TABLE public.papers ADD COLUMN IF NOT EXISTS public_id text UNIQUE;
ALTER TABLE public.papers ADD COLUMN IF NOT EXISTS times_used int DEFAULT 0;

-- Ratings & reviews
CREATE TABLE IF NOT EXISTS public.paper_ratings (
  id bigserial PRIMARY KEY,
  paper_id text NOT NULL,
  user_id uuid NOT NULL,
  rating int NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (paper_id, user_id)
);

-- AI audit results
CREATE TABLE IF NOT EXISTS public.paper_audits (
  paper_id text PRIMARY KEY,
  flagged boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
