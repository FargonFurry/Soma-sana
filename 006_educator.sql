-- Roles
CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id uuid PRIMARY KEY,
  role text NOT NULL DEFAULT 'student'
);

-- Tutor <-> student linking
CREATE TABLE IF NOT EXISTS public.tutor_link_requests (
  id bigserial PRIMARY KEY,
  tutor_id uuid NOT NULL,
  student_email text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.tutor_links (
  tutor_id uuid NOT NULL,
  student_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tutor_id, student_id)
);

-- Intervention alerts
CREATE TABLE IF NOT EXISTS public.intervention_alerts (
  id bigserial PRIMARY KEY,
  tutor_id uuid NOT NULL,
  student_id uuid NOT NULL,
  error_type text NOT NULL,
  count int NOT NULL DEFAULT 0,
  week_start date,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
