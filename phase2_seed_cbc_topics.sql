-- Phase 2: Seed sample CBC Mathematics topics (Grades 1-9)
-- Adjust column names if your `topics` table uses different fields.
-- Assumed columns:
--   public.topics(title, grade, subject, prerequisites)
-- where prerequisites is a jsonb array of prerequisite topic titles (strings).

begin;

-- Grade 1
insert into public.topics (title, grade, subject, prerequisites) values
  ('Whole Numbers 0-20', 1, 'Mathematics', '[]'::jsonb),
  ('Addition Facts (0-20)', 1, 'Mathematics', '[]'::jsonb),
  ('Subtraction Facts (0-20)', 1, 'Mathematics', '[]'::jsonb),
  ('2D Shapes & Symmetry', 1, 'Mathematics', '[]'::jsonb),
  ('Time Basics (Days & Months)', 1, 'Mathematics', '[]'::jsonb)
;

-- Grade 2
insert into public.topics (title, grade, subject, prerequisites) values
  ('Whole Numbers 0-100', 2, 'Mathematics', '["Whole Numbers 0-20"]'::jsonb),
  ('Addition Up to 100', 2, 'Mathematics', '["Addition Facts (0-20)","Whole Numbers 0-20"]'::jsonb),
  ('Subtraction Up to 100', 2, 'Mathematics', '["Subtraction Facts (0-20)","Whole Numbers 0-20"]'::jsonb),
  ('Multiplication as Repeated Addition', 2, 'Mathematics', '["Addition Facts (0-20)"]'::jsonb),
  ('Fractions as Sharing (Halves & Quarters)', 2, 'Mathematics', '["Whole Numbers 0-20"]'::jsonb)
;

-- Grade 3
insert into public.topics (title, grade, subject, prerequisites) values
  ('Place Value (Thousands)', 3, 'Mathematics', '["Whole Numbers 0-100"]'::jsonb),
  ('Fractions on Number Line', 3, 'Mathematics', '["Fractions as Sharing (Halves & Quarters)"]'::jsonb),
  ('Simple Word Problems', 3, 'Mathematics', '["Addition Up to 100","Subtraction Up to 100"]'::jsonb)
;

-- Grade 4-5
insert into public.topics (title, grade, subject, prerequisites) values
  ('Equivalent Fractions', 4, 'Mathematics', '["Fractions on Number Line"]'::jsonb),
  ('Linear Equations (First Steps)', 5, 'Mathematics', '["Equivalent Fractions"]'::jsonb)
;

-- Grade 6-9
insert into public.topics (title, grade, subject, prerequisites) values
  ('Solving Linear Equations', 6, 'Mathematics', '["Linear Equations (First Steps)"]'::jsonb),
  ('Word Problems (Multi-step)', 7, 'Mathematics', '["Simple Word Problems"]'::jsonb),
  ('Fractions & Algebra Connections', 8, 'Mathematics', '["Solving Linear Equations","Equivalent Fractions"]'::jsonb),
  ('Tricky Algebra Applications', 9, 'Mathematics', '["Fractions & Algebra Connections"]'::jsonb)
;

commit;

