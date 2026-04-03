ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username text UNIQUE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cover_url text;

-- Inventory for shop items (stored as JSON string for compatibility with existing JS)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS inventory_json text;
