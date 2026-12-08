-- ============================================================================
-- Migration: 20261208140000_db_generated_ids.sql
-- Purpose:   LOGIC-005 — Generate record PKs and member IDs in Postgres so
--            concurrent creates cannot collide or overwrite existing rows.
--            Existing rows and the DGH + 2-digit year + 5-digit sequence
--            member_id format (e.g. DGH2600167) remain unchanged.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Text PK defaults on dynamic tables (singletons settings/site_content kept)
-- ---------------------------------------------------------------------------

ALTER TABLE public.users         ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.leads         ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.projects      ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.assignments   ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.certificates  ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.announcements ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.payouts       ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.applicants    ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;
ALTER TABLE public.audit_logs    ALTER COLUMN id SET DEFAULT gen_random_uuid()::text;

-- ---------------------------------------------------------------------------
-- 2. Certificates qr_code_url default from DB-generated id
-- ---------------------------------------------------------------------------

ALTER TABLE public.certificates ALTER COLUMN qr_code_url SET DEFAULT '';

CREATE OR REPLACE FUNCTION public.certificates_default_qr_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.id IS NULL OR btrim(NEW.id) = '' THEN
    NEW.id := gen_random_uuid()::text;
  END IF;

  IF NEW.qr_code_url IS NULL OR btrim(NEW.qr_code_url) = '' THEN
    NEW.qr_code_url := '/verify/' || NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_certificates_default_qr_code ON public.certificates;
CREATE TRIGGER trg_certificates_default_qr_code
  BEFORE INSERT ON public.certificates
  FOR EACH ROW
  EXECUTE FUNCTION public.certificates_default_qr_code();

-- ---------------------------------------------------------------------------
-- 3. Race-safe member_id sequence + SECURITY DEFINER generator + trigger
-- ---------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.member_id_seq
  AS bigint
  INCREMENT BY 1
  MINVALUE 1
  NO MAXVALUE
  START WITH 167
  CACHE 1;

DO $$
DECLARE
  v_max bigint;
BEGIN
  SELECT GREATEST(
    166,
    COALESCE(
      MAX(
        CASE
          WHEN regexp_replace(COALESCE(member_id, ''), '\D', '', 'g') <> ''
            THEN right(regexp_replace(member_id, '\D', '', 'g'), 5)::bigint
          ELSE 0
        END
      ),
      0
    )
  )
  INTO v_max
  FROM public.users;

  PERFORM setval('public.member_id_seq', v_max, true);
END $$;

CREATE OR REPLACE FUNCTION public.next_member_id(
  p_join_year integer DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::integer
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_year integer;
  v_year_digits text;
  v_seq bigint;
  v_candidate text;
BEGIN
  IF p_join_year IS NOT NULL AND p_join_year BETWEEN 2000 AND 2100 THEN
    v_year := p_join_year;
  ELSE
    v_year := EXTRACT(YEAR FROM CURRENT_DATE)::integer;
  END IF;

  v_year_digits := right(v_year::text, 2);

  LOOP
    v_seq := nextval('public.member_id_seq');
    v_candidate := 'DGH' || v_year_digits || lpad(v_seq::text, 5, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.users u WHERE u.member_id = v_candidate
    );
  END LOOP;

  RETURN v_candidate;
END;
$$;

ALTER TABLE public.users ALTER COLUMN member_id SET DEFAULT '';

CREATE OR REPLACE FUNCTION public.users_assign_member_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.id IS NULL OR btrim(NEW.id) = '' THEN
    NEW.id := gen_random_uuid()::text;
  END IF;

  IF NEW.member_id IS NULL OR btrim(NEW.member_id) = '' THEN
    NEW.member_id := public.next_member_id(NEW.join_year);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_assign_member_id ON public.users;
CREATE TRIGGER trg_users_assign_member_id
  BEFORE INSERT ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.users_assign_member_id();

-- ---------------------------------------------------------------------------
-- 4. Least-privilege sequence and function grants
-- ---------------------------------------------------------------------------

REVOKE ALL ON SEQUENCE public.member_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON SEQUENCE public.member_id_seq TO service_role;

REVOKE ALL ON FUNCTION public.next_member_id(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.users_assign_member_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.certificates_default_qr_code() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.next_member_id(integer) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
