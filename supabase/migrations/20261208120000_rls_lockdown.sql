-- ============================================================================
-- Migration: 20261208120000_rls_lockdown.sql
-- Purpose:   SEC-002, SEC-009, SEC-010 — Replace open USING (true) policies
--            with role-based RLS keyed on auth.uid() -> users.auth_user_id,
--            column-level grants excluding password_hash, BEFORE UPDATE
--            column-lock triggers, safe public RPCs, and newsletter_subscribers.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Validation & Role Resolution Helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.has_ceo_master(p_perms jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_perms IS NOT NULL AND jsonb_typeof(p_perms) = 'array'
      THEN p_perms @> '["ceo_master"]'::jsonb
    ELSE false
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_valid_email(p_email text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT
    p_email IS NOT NULL
    AND btrim(p_email) <> ''
    AND lower(btrim(p_email)) ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$';
$$;

CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id
  FROM public.users u
  WHERE u.auth_user_id = auth.uid()
    AND u.status <> 'suspended'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
  v_tier text;
  v_perms jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT u.role, u.role_tier, u.custom_permissions
  INTO v_role, v_tier, v_perms
  FROM public.users u
  WHERE u.auth_user_id = auth.uid()
    AND u.status <> 'suspended'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_tier = 'ceo' OR public.has_ceo_master(v_perms) THEN
    RETURN 'ceo';
  END IF;

  IF v_tier = 'manager'
     OR (v_role = 'management' AND COALESCE(v_tier, '') NOT IN ('group_leader', 'member', 'intern', 'specialist', 'freelancer')) THEN
    RETURN 'manager';
  END IF;

  IF v_tier = 'group_leader' OR v_role = 'group_leader' THEN
    RETURN 'group_leader';
  END IF;

  RETURN 'member';
END;
$$;

CREATE OR REPLACE FUNCTION public.current_app_group_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.group_id
  FROM public.users u
  WHERE u.auth_user_id = auth.uid()
    AND u.status <> 'suspended'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.assignment_jsonb(p_notes text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_doc jsonb;
BEGIN
  IF p_notes IS NULL OR btrim(p_notes) = '' THEN
    RETURN '{}'::jsonb;
  END IF;
  v_doc := p_notes::jsonb;
  IF jsonb_typeof(v_doc) <> 'object' THEN
    RETURN '{}'::jsonb;
  END IF;
  RETURN v_doc;
EXCEPTION WHEN OTHERS THEN
  RETURN '{}'::jsonb;
END;
$$;

CREATE OR REPLACE FUNCTION public.assignment_squad(p_submission_notes text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT public.assignment_jsonb(p_submission_notes)->>'squad';
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_to_assignment(p_assigned_to text, p_submission_notes text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text;
  v_doc jsonb;
BEGIN
  v_uid := public.current_app_user_id();
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF p_assigned_to = v_uid THEN
    RETURN true;
  END IF;

  v_doc := public.assignment_jsonb(p_submission_notes);
  IF v_doc->>'assignedLeaderId' = v_uid THEN
    RETURN true;
  END IF;

  IF jsonb_typeof(v_doc->'assignedMemberIds') = 'array'
     AND (v_doc->'assignedMemberIds') ? v_uid THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Public Safe RPCs (About team cards + single-ID certificate verification)
-- ---------------------------------------------------------------------------

-- SEC-002: Exposes only public active profile columns for the About page.
CREATE OR REPLACE FUNCTION public.get_public_team_members()
RETURNS TABLE (
  id text,
  name text,
  title text,
  role text,
  role_tier text,
  group_id text,
  avatar_url text,
  specialties jsonb,
  bio text,
  short_info text,
  portfolio_url text,
  status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    u.id,
    u.name,
    u.title,
    u.role,
    u.role_tier,
    u.group_id,
    u.avatar_url,
    u.specialties,
    u.bio,
    u.short_info,
    u.portfolio_url,
    u.status
  FROM public.users u
  WHERE u.status = 'active'
  ORDER BY u.created_at ASC NULLS LAST, u.name ASC;
$$;

-- SEC-002: Returns at most one non-hidden, non-locked certificate by exact ID.
CREATE OR REPLACE FUNCTION public.verify_certificate(p_cert_id text)
RETURNS TABLE (
  id text,
  template_id text,
  member_id text,
  member_name text,
  member_dgh_id text,
  type text,
  document_title text,
  role_title text,
  start_date date,
  end_date date,
  issued_date date,
  status text,
  client_name text,
  project_details text,
  issued_by text,
  qr_code_url text,
  duration_text text,
  stipend_terms text,
  evaluation_criteria jsonb,
  intro_paragraph text,
  closing_paragraph text,
  signatory_name text,
  signatory_title text,
  watermark_text text,
  contact_email text,
  contact_phone text,
  contact_address text,
  pdf_config jsonb,
  created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    c.id,
    c.template_id,
    c.member_id,
    c.member_name,
    c.member_dgh_id,
    c.type,
    c.document_title,
    c.role_title,
    c.start_date,
    c.end_date,
    c.issued_date,
    c.status,
    c.client_name,
    c.project_details,
    c.issued_by,
    c.qr_code_url,
    c.duration_text,
    c.stipend_terms,
    c.evaluation_criteria,
    c.intro_paragraph,
    c.closing_paragraph,
    c.signatory_name,
    c.signatory_title,
    c.watermark_text,
    c.contact_email,
    c.contact_phone,
    c.contact_address,
    CASE
      WHEN c.pdf_config IS NULL THEN NULL
      ELSE c.pdf_config - 'notes'
    END AS pdf_config,
    c.created_at
  FROM public.certificates c
  WHERE p_cert_id IS NOT NULL
    AND btrim(p_cert_id) <> ''
    AND c.id = btrim(p_cert_id)
    AND COALESCE((c.pdf_config->>'isHidden')::boolean, false) = false
    AND COALESCE((c.pdf_config->>'isLocked')::boolean, false) = false
  LIMIT 1;
$$;

-- ---------------------------------------------------------------------------
-- 3. Newsletter Subscribers Table (SEC-009, A7)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  email text NOT NULL,
  created_at timestamptz DEFAULT now() NOT NULL,
  source text DEFAULT 'footer' NOT NULL
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'newsletter_subscribers_email_key'
      AND conrelid = 'public.newsletter_subscribers'::regclass
  ) THEN
    ALTER TABLE public.newsletter_subscribers
      ADD CONSTRAINT newsletter_subscribers_email_key UNIQUE (email);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'newsletter_subscribers_email_format_chk'
      AND conrelid = 'public.newsletter_subscribers'::regclass
  ) THEN
    ALTER TABLE public.newsletter_subscribers
      ADD CONSTRAINT newsletter_subscribers_email_format_chk
      CHECK (email = lower(btrim(email)) AND public.is_valid_email(email));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'newsletter_subscribers_source_chk'
      AND conrelid = 'public.newsletter_subscribers'::regclass
  ) THEN
    ALTER TABLE public.newsletter_subscribers
      ADD CONSTRAINT newsletter_subscribers_source_chk
      CHECK (char_length(btrim(source)) > 0);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. BEFORE UPDATE Column-Lock Triggers
-- ---------------------------------------------------------------------------

-- SEC-002: Prevent non-admins from changing admin-only columns on public.users,
-- and prevent managers from escalating to or modifying CEO accounts.
CREATE OR REPLACE FUNCTION public.users_enforce_column_locks()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Cannot modify immutable user identity columns'
      USING ERRCODE = '42501';
  END IF;

  v_role := public.current_app_role();

  IF v_role IS NULL OR v_role NOT IN ('ceo', 'manager') THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.role_tier IS DISTINCT FROM OLD.role_tier
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.custom_permissions IS DISTINCT FROM OLD.custom_permissions
       OR NEW.member_id IS DISTINCT FROM OLD.member_id
       OR NEW.email IS DISTINCT FROM OLD.email
       OR NEW.group_id IS DISTINCT FROM OLD.group_id
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.join_year IS DISTINCT FROM OLD.join_year THEN
      RAISE EXCEPTION 'Insufficient privilege to modify protected user columns'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.is_first_login IS DISTINCT FROM OLD.is_first_login
       AND NOT (OLD.is_first_login IS TRUE AND NEW.is_first_login IS FALSE) THEN
      RAISE EXCEPTION 'Insufficient privilege to modify is_first_login'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  IF v_role = 'manager' THEN
    IF OLD.role_tier = 'ceo' OR public.has_ceo_master(OLD.custom_permissions) THEN
      RAISE EXCEPTION 'Managers cannot modify CEO accounts'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.role_tier = 'ceo' OR public.has_ceo_master(NEW.custom_permissions) THEN
      RAISE EXCEPTION 'Managers cannot assign CEO privileges'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_enforce_column_locks ON public.users;
CREATE TRIGGER trg_users_enforce_column_locks
  BEFORE UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.users_enforce_column_locks();

-- SEC-002: Prevent non-admins from changing assignment ownership or payout fields.
CREATE OR REPLACE FUNCTION public.assignments_enforce_field_locks()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF COALESCE(public.current_app_role(), '') NOT IN ('ceo', 'manager') THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.assigned_to_user_id IS DISTINCT FROM OLD.assigned_to_user_id
       OR NEW.payout_amount IS DISTINCT FROM OLD.payout_amount
       OR NEW.currency IS DISTINCT FROM OLD.currency THEN
      RAISE EXCEPTION 'Insufficient privilege to modify protected assignment fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assignments_enforce_field_locks ON public.assignments;
CREATE TRIGGER trg_assignments_enforce_field_locks
  BEFORE UPDATE ON public.assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.assignments_enforce_field_locks();

-- ---------------------------------------------------------------------------
-- 5. Drop all existing public policies & enable RLS on all 12 tables
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END $$;

ALTER TABLE public.announcements          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applicants             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_content           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users                  ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 6. Explicit Per-Operation RLS Policies
-- ---------------------------------------------------------------------------

-- == public.users ==
CREATE POLICY users_select_scoped
  ON public.users FOR SELECT TO authenticated
  USING (
    id = public.current_app_user_id()
    OR public.current_app_role() IN ('ceo', 'manager')
    OR (
      public.current_app_role() = 'group_leader'
      AND group_id IS NOT NULL
      AND group_id = public.current_app_group_id()
    )
  );

CREATE POLICY users_insert_admin
  ON public.users FOR INSERT TO authenticated
  WITH CHECK (
    public.current_app_role() = 'ceo'
    OR (
      public.current_app_role() = 'manager'
      AND role_tier <> 'ceo'
      AND NOT public.has_ceo_master(custom_permissions)
    )
  );

CREATE POLICY users_update_scoped
  ON public.users FOR UPDATE TO authenticated
  USING (
    id = public.current_app_user_id()
    OR public.current_app_role() = 'ceo'
    OR (
      public.current_app_role() = 'manager'
      AND role_tier <> 'ceo'
      AND NOT public.has_ceo_master(custom_permissions)
    )
  )
  WITH CHECK (
    id = public.current_app_user_id()
    OR public.current_app_role() = 'ceo'
    OR (
      public.current_app_role() = 'manager'
      AND role_tier <> 'ceo'
      AND NOT public.has_ceo_master(custom_permissions)
    )
  );

CREATE POLICY users_delete_admin
  ON public.users FOR DELETE TO authenticated
  USING (
    id <> public.current_app_user_id()
    AND (
      public.current_app_role() = 'ceo'
      OR (
        public.current_app_role() = 'manager'
        AND role_tier <> 'ceo'
        AND NOT public.has_ceo_master(custom_permissions)
      )
    )
  );

-- == public.leads ==
CREATE POLICY leads_select_admin
  ON public.leads FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY leads_insert_anon
  ON public.leads FOR INSERT TO anon
  WITH CHECK (
    char_length(btrim(client_name)) > 0
    AND public.is_valid_email(email)
    AND char_length(btrim(scope_description)) > 0
    AND assigned_to IS NULL
    AND status IN ('new', 'new_lead', 'under_review')
  );

CREATE POLICY leads_insert_authenticated
  ON public.leads FOR INSERT TO authenticated
  WITH CHECK (
    public.current_app_role() IN ('ceo', 'manager')
    OR (
      public.current_app_role() IN ('member', 'group_leader')
      AND char_length(btrim(client_name)) > 0
      AND public.is_valid_email(email)
      AND char_length(btrim(scope_description)) > 0
      AND (assigned_to IS NULL OR assigned_to = public.current_app_user_id())
      AND status IN ('new', 'new_lead', 'under_review')
    )
  );

CREATE POLICY leads_update_admin
  ON public.leads FOR UPDATE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'))
  WITH CHECK (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY leads_delete_admin
  ON public.leads FOR DELETE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

-- == public.applicants ==
CREATE POLICY applicants_select_admin
  ON public.applicants FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY applicants_insert_anon
  ON public.applicants FOR INSERT TO anon
  WITH CHECK (
    char_length(btrim(name)) > 0
    AND public.is_valid_email(email)
    AND status = 'pending'
    AND rejection_reason IS NULL
    AND follow_up_notes IS NULL
  );

CREATE POLICY applicants_insert_authenticated
  ON public.applicants FOR INSERT TO authenticated
  WITH CHECK (
    public.current_app_role() IN ('ceo', 'manager')
    OR (
      public.current_app_role() IN ('member', 'group_leader')
      AND char_length(btrim(name)) > 0
      AND public.is_valid_email(email)
      AND status = 'pending'
      AND rejection_reason IS NULL
      AND follow_up_notes IS NULL
    )
  );

CREATE POLICY applicants_update_admin
  ON public.applicants FOR UPDATE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'))
  WITH CHECK (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY applicants_delete_admin
  ON public.applicants FOR DELETE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

-- == public.projects ==
CREATE POLICY projects_select_admin
  ON public.projects FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY projects_insert_admin
  ON public.projects FOR INSERT TO authenticated
  WITH CHECK (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY projects_update_admin
  ON public.projects FOR UPDATE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'))
  WITH CHECK (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY projects_delete_admin
  ON public.projects FOR DELETE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

-- == public.assignments ==
CREATE POLICY assignments_select_scoped
  ON public.assignments FOR SELECT TO authenticated
  USING (
    public.current_app_role() IN ('ceo', 'manager')
    OR public.is_assigned_to_assignment(assigned_to_user_id, submission_notes)
    OR (
      public.current_app_role() = 'group_leader'
      AND public.assignment_squad(submission_notes) = public.current_app_group_id()
    )
  );

CREATE POLICY assignments_insert_admin
  ON public.assignments FOR INSERT TO authenticated
  WITH CHECK (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY assignments_update_scoped
  ON public.assignments FOR UPDATE TO authenticated
  USING (
    public.current_app_role() IN ('ceo', 'manager')
    OR public.is_assigned_to_assignment(assigned_to_user_id, submission_notes)
    OR (
      public.current_app_role() = 'group_leader'
      AND public.assignment_squad(submission_notes) = public.current_app_group_id()
    )
  )
  WITH CHECK (
    public.current_app_role() IN ('ceo', 'manager')
    OR public.is_assigned_to_assignment(assigned_to_user_id, submission_notes)
    OR (
      public.current_app_role() = 'group_leader'
      AND public.assignment_squad(submission_notes) = public.current_app_group_id()
    )
  );

CREATE POLICY assignments_delete_admin
  ON public.assignments FOR DELETE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

-- == public.certificates ==
CREATE POLICY certificates_select_scoped
  ON public.certificates FOR SELECT TO authenticated
  USING (
    public.current_app_role() IN ('ceo', 'manager')
    OR (
      member_id = public.current_app_user_id()
      AND COALESCE((pdf_config->>'isHidden')::boolean, false) = false
    )
  );

CREATE POLICY certificates_insert_admin
  ON public.certificates FOR INSERT TO authenticated
  WITH CHECK (
    public.current_app_role() = 'ceo'
    OR (public.current_app_role() = 'manager' AND status = 'valid')
  );

CREATE POLICY certificates_update_ceo
  ON public.certificates FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'ceo')
  WITH CHECK (public.current_app_role() = 'ceo');

CREATE POLICY certificates_update_manager
  ON public.certificates FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'manager' AND status <> 'revoked')
  WITH CHECK (public.current_app_role() = 'manager' AND status = 'valid');

CREATE POLICY certificates_delete_ceo
  ON public.certificates FOR DELETE TO authenticated
  USING (public.current_app_role() = 'ceo');

-- == public.announcements ==
CREATE POLICY announcements_select_scoped
  ON public.announcements FOR SELECT TO authenticated
  USING (
    public.current_app_role() IN ('ceo', 'manager')
    OR (
      public.current_app_role() IN ('member', 'group_leader')
      AND (
        scope = 'global'
        OR (scope = 'group' AND group_id = public.current_app_group_id())
      )
    )
  );

CREATE POLICY announcements_insert_scoped
  ON public.announcements FOR INSERT TO authenticated
  WITH CHECK (
    (public.current_app_role() IN ('ceo', 'manager') AND author_id = public.current_app_user_id())
    OR (
      public.current_app_role() = 'group_leader'
      AND scope = 'group'
      AND group_id = public.current_app_group_id()
      AND author_id = public.current_app_user_id()
    )
  );

CREATE POLICY announcements_update_ceo
  ON public.announcements FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'ceo')
  WITH CHECK (public.current_app_role() = 'ceo');

CREATE POLICY announcements_update_manager_own
  ON public.announcements FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'manager' AND author_id = public.current_app_user_id())
  WITH CHECK (public.current_app_role() = 'manager' AND author_id = public.current_app_user_id());

CREATE POLICY announcements_update_leader_own
  ON public.announcements FOR UPDATE TO authenticated
  USING (
    public.current_app_role() = 'group_leader'
    AND author_id = public.current_app_user_id()
    AND scope = 'group'
    AND group_id = public.current_app_group_id()
  )
  WITH CHECK (
    public.current_app_role() = 'group_leader'
    AND author_id = public.current_app_user_id()
    AND scope = 'group'
    AND group_id = public.current_app_group_id()
  );

CREATE POLICY announcements_delete_scoped
  ON public.announcements FOR DELETE TO authenticated
  USING (
    public.current_app_role() = 'ceo'
    OR (
      public.current_app_role() IN ('manager', 'group_leader')
      AND author_id = public.current_app_user_id()
    )
  );

-- == public.payouts ==
CREATE POLICY payouts_select_scoped
  ON public.payouts FOR SELECT TO authenticated
  USING (
    public.current_app_role() IN ('ceo', 'manager')
    OR user_id = public.current_app_user_id()
  );

CREATE POLICY payouts_insert_ceo
  ON public.payouts FOR INSERT TO authenticated
  WITH CHECK (public.current_app_role() = 'ceo');

CREATE POLICY payouts_update_ceo
  ON public.payouts FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'ceo')
  WITH CHECK (public.current_app_role() = 'ceo');

CREATE POLICY payouts_delete_ceo
  ON public.payouts FOR DELETE TO authenticated
  USING (public.current_app_role() = 'ceo');

-- == public.audit_logs (append-only) ==
CREATE POLICY audit_logs_select_admin
  ON public.audit_logs FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY audit_logs_insert_admin
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (
    public.current_app_role() IN ('ceo', 'manager')
    AND actor_id = public.current_app_user_id()
  );

-- == public.settings ==
CREATE POLICY settings_select_admin
  ON public.settings FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager') AND id = 'global');

CREATE POLICY settings_insert_ceo
  ON public.settings FOR INSERT TO authenticated
  WITH CHECK (public.current_app_role() = 'ceo' AND id = 'global');

CREATE POLICY settings_update_ceo
  ON public.settings FOR UPDATE TO authenticated
  USING (public.current_app_role() = 'ceo' AND id = 'global')
  WITH CHECK (public.current_app_role() = 'ceo' AND id = 'global');

-- == public.site_content ==
CREATE POLICY site_content_select_public
  ON public.site_content FOR SELECT TO anon, authenticated
  USING (id = 'primary_cms');

CREATE POLICY site_content_insert_admin
  ON public.site_content FOR INSERT TO authenticated
  WITH CHECK (public.current_app_role() IN ('ceo', 'manager') AND id = 'primary_cms');

CREATE POLICY site_content_update_admin
  ON public.site_content FOR UPDATE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager') AND id = 'primary_cms')
  WITH CHECK (public.current_app_role() IN ('ceo', 'manager') AND id = 'primary_cms');

-- == public.newsletter_subscribers (SEC-009) ==
CREATE POLICY newsletter_subscribers_select_admin
  ON public.newsletter_subscribers FOR SELECT TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

CREATE POLICY newsletter_subscribers_insert_public
  ON public.newsletter_subscribers FOR INSERT TO anon, authenticated
  WITH CHECK (
    email = lower(btrim(email))
    AND public.is_valid_email(email)
    AND char_length(btrim(source)) > 0
  );

CREATE POLICY newsletter_subscribers_delete_admin
  ON public.newsletter_subscribers FOR DELETE TO authenticated
  USING (public.current_app_role() IN ('ceo', 'manager'));

-- ---------------------------------------------------------------------------
-- 7. Grants, Column-Level Grants, Function Execute & Default Privileges
-- ---------------------------------------------------------------------------

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- anon: minimal public CMS + validated form inserts only
GRANT SELECT ON TABLE public.site_content TO anon;
GRANT INSERT ON TABLE public.leads, public.applicants, public.newsletter_subscribers TO anon;

-- authenticated: explicit table grants (users uses column-level grants excluding password_hash)
GRANT SELECT (
  id, name, email, role, role_tier, group_id, title, avatar_url, specialties,
  status, join_year, bio, phone, member_id, is_first_login, custom_permissions,
  created_at, updated_at, short_info, portfolio_url, auth_user_id
) ON TABLE public.users TO authenticated;

GRANT INSERT (
  id, name, email, role, role_tier, group_id, title, avatar_url, specialties,
  status, join_year, bio, phone, member_id, is_first_login, custom_permissions,
  created_at, updated_at, short_info, portfolio_url, auth_user_id
) ON TABLE public.users TO authenticated;

GRANT UPDATE (
  id, name, email, role, role_tier, group_id, title, avatar_url, specialties,
  status, join_year, bio, phone, member_id, is_first_login, custom_permissions,
  updated_at, short_info, portfolio_url
) ON TABLE public.users TO authenticated;

GRANT DELETE ON TABLE public.users TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.leads,
  public.applicants,
  public.projects,
  public.assignments,
  public.certificates,
  public.announcements,
  public.payouts
TO authenticated;

GRANT SELECT, INSERT ON TABLE public.audit_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.settings, public.site_content TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.newsletter_subscribers TO authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Function execution rights
REVOKE ALL ON FUNCTION public.has_ceo_master(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_valid_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_app_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_app_group_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assignment_jsonb(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assignment_squad(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_assigned_to_assignment(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_public_team_members() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_certificate(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.users_enforce_column_locks() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assignments_enforce_field_locks() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  public.get_public_team_members(),
  public.verify_certificate(text),
  public.is_valid_email(text)
TO anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION
  public.has_ceo_master(jsonb),
  public.current_app_user_id(),
  public.current_app_role(),
  public.current_app_group_id(),
  public.assignment_jsonb(text),
  public.assignment_squad(text),
  public.is_assigned_to_assignment(text, text)
TO authenticated, service_role;

-- Prevent future tables/sequences/functions from auto-granting to anon/authenticated
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
