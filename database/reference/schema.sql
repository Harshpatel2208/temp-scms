--
-- PostgreSQL database dump
--

\restrict HTs8rTPshrOfo3Z3g2kW4D3t5hXy2oTg6Ff0dCxgqhRiBvOMLLvhJj6bSG527rT

-- Dumped from database version 16.15 (Homebrew)
-- Dumped by pg_dump version 16.15 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: audit_log_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_log_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = '42501'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.action IS DISTINCT FROM OLD.action OR NEW.entity IS DISTINCT FROM OLD.entity
     OR NEW.entity_id IS DISTINCT FROM OLD.entity_id OR NEW.meta IS DISTINCT FROM OLD.meta OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (NEW.actor_id IS NOT NULL AND NEW.actor_id IS DISTINCT FROM OLD.actor_id) THEN
    RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;


--
-- Name: enforce_marks_max(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.enforce_marks_max() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE mx numeric;
BEGIN
  SELECT max_marks INTO mx FROM exams WHERE id = NEW.exam_id;
  IF NEW.marks > mx THEN
    RAISE EXCEPTION 'marks % exceed maximum % for exam %', NEW.marks, mx, NEW.exam_id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: absences; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.absences (
    id integer NOT NULL,
    professor_id uuid NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    reason text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT absences_check CHECK ((date_to >= date_from)),
    CONSTRAINT absences_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: absences_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.absences_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: absences_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.absences_id_seq OWNED BY public.absences.id;


--
-- Name: academic_terms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.academic_terms (
    id integer NOT NULL,
    name text NOT NULL,
    start_date date NOT NULL,
    auto_start boolean DEFAULT true NOT NULL,
    promote_students boolean DEFAULT true NOT NULL,
    max_semester smallint DEFAULT 8 NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    started_at timestamp with time zone,
    started_by uuid,
    summary jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT academic_terms_max_semester_check CHECK (((max_semester >= 1) AND (max_semester <= 12))),
    CONSTRAINT academic_terms_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'started'::text])))
);


--
-- Name: academic_terms_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.academic_terms_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: academic_terms_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.academic_terms_id_seq OWNED BY public.academic_terms.id;


--
-- Name: ai_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_usage (
    id bigint NOT NULL,
    user_id uuid,
    feature text NOT NULL,
    input_tokens integer,
    output_tokens integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ai_usage_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ai_usage_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ai_usage_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.ai_usage_id_seq OWNED BY public.ai_usage.id;


--
-- Name: attendance_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_records (
    session_id bigint NOT NULL,
    student_id uuid NOT NULL,
    status character(1) NOT NULL,
    CONSTRAINT attendance_records_status_check CHECK ((status = ANY (ARRAY['P'::bpchar, 'A'::bpchar, 'L'::bpchar])))
);


--
-- Name: attendance_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_sessions (
    id bigint NOT NULL,
    subject_id integer NOT NULL,
    professor_id uuid NOT NULL,
    session_date date NOT NULL,
    slot smallint DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    division_id integer,
    CONSTRAINT attendance_sessions_slot_check CHECK (((slot >= 1) AND (slot <= 12)))
);


--
-- Name: attendance_sessions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attendance_sessions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attendance_sessions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attendance_sessions_id_seq OWNED BY public.attendance_sessions.id;


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    actor_id uuid,
    action text NOT NULL,
    entity text,
    entity_id text,
    meta jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


--
-- Name: book_loans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.book_loans (
    id bigint NOT NULL,
    book_id integer NOT NULL,
    user_id uuid NOT NULL,
    issued_on date DEFAULT CURRENT_DATE NOT NULL,
    due_on date NOT NULL,
    returned_on date,
    fine numeric(10,2) DEFAULT 0 NOT NULL,
    invoice_id bigint,
    issued_by uuid,
    CONSTRAINT book_loans_fine_check CHECK ((fine >= (0)::numeric))
);


--
-- Name: book_loans_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.book_loans_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: book_loans_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.book_loans_id_seq OWNED BY public.book_loans.id;


--
-- Name: books; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.books (
    id integer NOT NULL,
    isbn text,
    title text NOT NULL,
    author text NOT NULL,
    category text,
    shelf text,
    copies smallint DEFAULT 1 NOT NULL,
    CONSTRAINT books_copies_check CHECK ((copies >= 0))
);


--
-- Name: books_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.books_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: books_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.books_id_seq OWNED BY public.books.id;


--
-- Name: cabin_hours; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cabin_hours (
    id integer NOT NULL,
    professor_id uuid NOT NULL,
    weekday smallint NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    CONSTRAINT cabin_hours_check CHECK ((end_time > start_time)),
    CONSTRAINT cabin_hours_weekday_check CHECK (((weekday >= 0) AND (weekday <= 6)))
);


--
-- Name: cabin_hours_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cabin_hours_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cabin_hours_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cabin_hours_id_seq OWNED BY public.cabin_hours.id;


--
-- Name: cabins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cabins (
    id integer NOT NULL,
    name text NOT NULL,
    building text,
    floor text
);


--
-- Name: cabins_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cabins_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cabins_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cabins_id_seq OWNED BY public.cabins.id;


--
-- Name: companies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.companies (
    id integer NOT NULL,
    name text NOT NULL,
    website text,
    description text
);


--
-- Name: companies_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.companies_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: companies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.companies_id_seq OWNED BY public.companies.id;


--
-- Name: departments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.departments (
    id integer NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT departments_code_check CHECK ((code ~ '^[A-Z0-9]{2,8}$'::text))
);


--
-- Name: departments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.departments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: departments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.departments_id_seq OWNED BY public.departments.id;


--
-- Name: division_access_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.division_access_requests (
    id bigint NOT NULL,
    requester_id uuid NOT NULL,
    division_id integer NOT NULL,
    fields text[] DEFAULT '{}'::text[] NOT NULL,
    reason text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    expires_at timestamp with time zone,
    decision_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT division_access_requests_fields_check CHECK ((fields <@ ARRAY['contact'::text, 'guardian'::text, 'address'::text, 'photo'::text, 'academics'::text])),
    CONSTRAINT division_access_requests_reason_check CHECK ((length(reason) >= 5)),
    CONSTRAINT division_access_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'denied'::text, 'revoked'::text])))
);


--
-- Name: division_access_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.division_access_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: division_access_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.division_access_requests_id_seq OWNED BY public.division_access_requests.id;


--
-- Name: divisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.divisions (
    id integer NOT NULL,
    dept_id integer NOT NULL,
    semester smallint NOT NULL,
    name text NOT NULL,
    mentor_id uuid,
    CONSTRAINT divisions_name_check CHECK ((name ~ '^[A-Za-z0-9]{1,6}$'::text)),
    CONSTRAINT divisions_semester_check CHECK (((semester >= 1) AND (semester <= 12)))
);


--
-- Name: divisions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.divisions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: divisions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.divisions_id_seq OWNED BY public.divisions.id;


--
-- Name: elective_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.elective_groups (
    id integer NOT NULL,
    dept_id integer NOT NULL,
    semester smallint NOT NULL,
    name text NOT NULL,
    pick_count smallint DEFAULT 1 NOT NULL,
    open boolean DEFAULT true NOT NULL,
    CONSTRAINT elective_groups_name_check CHECK (((length(name) >= 2) AND (length(name) <= 80))),
    CONSTRAINT elective_groups_pick_count_check CHECK (((pick_count >= 1) AND (pick_count <= 6))),
    CONSTRAINT elective_groups_semester_check CHECK (((semester >= 1) AND (semester <= 12)))
);


--
-- Name: elective_groups_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.elective_groups_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: elective_groups_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.elective_groups_id_seq OWNED BY public.elective_groups.id;


--
-- Name: employee_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_seq
    START WITH 1001
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: enrollment_counters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enrollment_counters (
    dept_id integer NOT NULL,
    year smallint NOT NULL,
    last_seq integer DEFAULT 0 NOT NULL
);


--
-- Name: exam_duties; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exam_duties (
    exam_id integer NOT NULL,
    hall_id integer NOT NULL,
    professor_id uuid NOT NULL
);


--
-- Name: exam_halls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exam_halls (
    id integer NOT NULL,
    name text NOT NULL,
    rows_count smallint NOT NULL,
    cols_count smallint NOT NULL,
    CONSTRAINT exam_halls_cols_count_check CHECK (((cols_count >= 1) AND (cols_count <= 60))),
    CONSTRAINT exam_halls_rows_count_check CHECK (((rows_count >= 1) AND (rows_count <= 60)))
);


--
-- Name: exam_halls_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.exam_halls_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: exam_halls_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.exam_halls_id_seq OWNED BY public.exam_halls.id;


--
-- Name: exams; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exams (
    id integer NOT NULL,
    name text NOT NULL,
    subject_id integer NOT NULL,
    kind text DEFAULT 'internal'::text NOT NULL,
    exam_date date NOT NULL,
    start_time time without time zone,
    max_marks numeric(6,2) NOT NULL,
    published boolean DEFAULT false NOT NULL,
    CONSTRAINT exams_kind_check CHECK ((kind = ANY (ARRAY['internal'::text, 'midterm'::text, 'endsem'::text, 'practical'::text]))),
    CONSTRAINT exams_max_marks_check CHECK ((max_marks > (0)::numeric))
);


--
-- Name: exams_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.exams_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: exams_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.exams_id_seq OWNED BY public.exams.id;


--
-- Name: faculty_ranks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.faculty_ranks (
    id integer NOT NULL,
    name text NOT NULL,
    level smallint NOT NULL,
    is_head boolean DEFAULT false NOT NULL,
    base_salary numeric(12,2) NOT NULL,
    hra_percent numeric(5,2) DEFAULT 20 NOT NULL,
    da_percent numeric(5,2) DEFAULT 10 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    staff_type text DEFAULT 'faculty'::text NOT NULL,
    increment_percent numeric(5,2) DEFAULT 3 NOT NULL,
    CONSTRAINT faculty_ranks_base_salary_check CHECK ((base_salary >= (0)::numeric)),
    CONSTRAINT faculty_ranks_da_percent_check CHECK (((da_percent >= (0)::numeric) AND (da_percent <= (100)::numeric))),
    CONSTRAINT faculty_ranks_hra_percent_check CHECK (((hra_percent >= (0)::numeric) AND (hra_percent <= (100)::numeric))),
    CONSTRAINT faculty_ranks_increment_percent_check CHECK (((increment_percent >= (0)::numeric) AND (increment_percent <= (30)::numeric))),
    CONSTRAINT faculty_ranks_level_check CHECK (((level >= 1) AND (level <= 20))),
    CONSTRAINT faculty_ranks_staff_type_check CHECK ((staff_type = ANY (ARRAY['faculty'::text, 'lab'::text])))
);


--
-- Name: faculty_ranks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.faculty_ranks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: faculty_ranks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.faculty_ranks_id_seq OWNED BY public.faculty_ranks.id;


--
-- Name: fee_invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fee_invoices (
    id bigint NOT NULL,
    student_id uuid NOT NULL,
    structure_id integer NOT NULL,
    amount numeric(12,2) NOT NULL,
    paid_amount numeric(12,2) DEFAULT 0 NOT NULL,
    due_date date NOT NULL,
    CONSTRAINT fee_invoices_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT fee_invoices_check CHECK (((paid_amount >= (0)::numeric) AND (paid_amount <= amount)))
);


--
-- Name: fee_invoices_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.fee_invoices_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: fee_invoices_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.fee_invoices_id_seq OWNED BY public.fee_invoices.id;


--
-- Name: fee_structures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fee_structures (
    id integer NOT NULL,
    name text NOT NULL,
    dept_id integer NOT NULL,
    semester smallint NOT NULL,
    amount numeric(12,2) NOT NULL,
    due_date date NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    term_id integer,
    template_id integer,
    CONSTRAINT fee_structures_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT fee_structures_semester_check CHECK (((semester >= 1) AND (semester <= 12)))
);


--
-- Name: fee_structures_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.fee_structures_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: fee_structures_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.fee_structures_id_seq OWNED BY public.fee_structures.id;


--
-- Name: fee_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fee_templates (
    id integer NOT NULL,
    name text NOT NULL,
    dept_id integer,
    semester smallint,
    amount numeric(12,2) NOT NULL,
    due_days integer DEFAULT 30 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fee_templates_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT fee_templates_due_days_check CHECK (((due_days >= 0) AND (due_days <= 365))),
    CONSTRAINT fee_templates_semester_check CHECK (((semester >= 1) AND (semester <= 12)))
);


--
-- Name: fee_templates_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.fee_templates_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: fee_templates_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.fee_templates_id_seq OWNED BY public.fee_templates.id;


--
-- Name: hostel_allocations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hostel_allocations (
    id integer NOT NULL,
    student_id uuid NOT NULL,
    room_id integer NOT NULL,
    from_date date DEFAULT CURRENT_DATE NOT NULL,
    to_date date,
    status text DEFAULT 'active'::text NOT NULL,
    invoice_id bigint,
    CONSTRAINT hostel_allocations_status_check CHECK ((status = ANY (ARRAY['active'::text, 'vacated'::text])))
);


--
-- Name: hostel_allocations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hostel_allocations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hostel_allocations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hostel_allocations_id_seq OWNED BY public.hostel_allocations.id;


--
-- Name: hostel_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hostel_requests (
    id integer NOT NULL,
    student_id uuid NOT NULL,
    hostel_id integer,
    note text,
    status text DEFAULT 'pending'::text NOT NULL,
    decided_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT hostel_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);


--
-- Name: hostel_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hostel_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hostel_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hostel_requests_id_seq OWNED BY public.hostel_requests.id;


--
-- Name: hostel_rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hostel_rooms (
    id integer NOT NULL,
    hostel_id integer NOT NULL,
    room_no text NOT NULL,
    capacity smallint DEFAULT 2 NOT NULL,
    CONSTRAINT hostel_rooms_capacity_check CHECK (((capacity >= 1) AND (capacity <= 12)))
);


--
-- Name: hostel_rooms_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hostel_rooms_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hostel_rooms_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hostel_rooms_id_seq OWNED BY public.hostel_rooms.id;


--
-- Name: hostels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hostels (
    id integer NOT NULL,
    name text NOT NULL,
    gender text DEFAULT 'mixed'::text NOT NULL,
    fee_per_semester numeric(12,2) DEFAULT 0 NOT NULL,
    warden_note text,
    CONSTRAINT hostels_fee_per_semester_check CHECK ((fee_per_semester >= (0)::numeric)),
    CONSTRAINT hostels_gender_check CHECK ((gender = ANY (ARRAY['male'::text, 'female'::text, 'mixed'::text])))
);


--
-- Name: hostels_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hostels_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hostels_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hostels_id_seq OWNED BY public.hostels.id;


--
-- Name: idempotency_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.idempotency_keys (
    user_id uuid NOT NULL,
    key text NOT NULL,
    route text NOT NULL,
    status_code integer,
    response jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT idempotency_keys_key_check CHECK (((length(key) >= 8) AND (length(key) <= 100)))
);


--
-- Name: increment_cycles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.increment_cycles (
    id integer NOT NULL,
    name text NOT NULL,
    effective_date date NOT NULL,
    auto_apply boolean DEFAULT true NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    applied_at timestamp with time zone,
    applied_by uuid,
    summary jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT increment_cycles_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'applied'::text])))
);


--
-- Name: increment_cycles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.increment_cycles_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: increment_cycles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.increment_cycles_id_seq OWNED BY public.increment_cycles.id;


--
-- Name: increment_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.increment_log (
    cycle_id integer NOT NULL,
    user_id uuid NOT NULL,
    old_basic numeric(12,2) NOT NULL,
    new_basic numeric(12,2) NOT NULL,
    percent numeric(5,2) NOT NULL
);


--
-- Name: lab_assistant_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lab_assistant_profiles (
    user_id uuid NOT NULL,
    dept_id integer NOT NULL,
    rank_id integer,
    designation text,
    joining_date date DEFAULT CURRENT_DATE NOT NULL
);


--
-- Name: marks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.marks (
    exam_id integer NOT NULL,
    student_id uuid NOT NULL,
    marks numeric(6,2) NOT NULL,
    entered_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT marks_marks_check CHECK ((marks >= (0)::numeric))
);


--
-- Name: module_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.module_access (
    id integer NOT NULL,
    user_id uuid NOT NULL,
    module text NOT NULL,
    granted_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT module_access_module_check CHECK ((module = ANY (ARRAY['library'::text, 'hostel'::text, 'transport'::text, 'placement'::text])))
);


--
-- Name: module_access_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.module_access_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: module_access_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.module_access_id_seq OWNED BY public.module_access.id;


--
-- Name: notification_prefs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_prefs (
    user_id uuid NOT NULL,
    email boolean DEFAULT true NOT NULL,
    sms boolean DEFAULT false NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    link text,
    dedupe_key text,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outbox (
    id bigint NOT NULL,
    channel text NOT NULL,
    user_id uuid,
    to_address text NOT NULL,
    subject text,
    body text NOT NULL,
    kind text,
    status text DEFAULT 'queued'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    last_error text,
    provider text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    CONSTRAINT outbox_channel_check CHECK ((channel = ANY (ARRAY['email'::text, 'sms'::text]))),
    CONSTRAINT outbox_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'sent'::text, 'failed'::text])))
);


--
-- Name: outbox_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.outbox_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: outbox_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.outbox_id_seq OWNED BY public.outbox.id;


--
-- Name: parent_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.parent_links (
    parent_id uuid NOT NULL,
    student_id uuid NOT NULL,
    relation text DEFAULT 'guardian'::text NOT NULL
);


--
-- Name: payment_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_orders (
    id bigint NOT NULL,
    invoice_id bigint NOT NULL,
    student_id uuid NOT NULL,
    amount numeric(12,2) NOT NULL,
    provider text NOT NULL,
    provider_order_id text NOT NULL,
    provider_payment_id text,
    status text DEFAULT 'created'::text NOT NULL,
    failure_reason text,
    payment_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    paid_at timestamp with time zone,
    payer_id uuid,
    CONSTRAINT payment_orders_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT payment_orders_provider_check CHECK ((provider = ANY (ARRAY['mock'::text, 'razorpay'::text]))),
    CONSTRAINT payment_orders_status_check CHECK ((status = ANY (ARRAY['created'::text, 'paid'::text, 'failed'::text, 'needs_refund'::text])))
);


--
-- Name: payment_orders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payment_orders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payment_orders_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payment_orders_id_seq OWNED BY public.payment_orders.id;


--
-- Name: receipt_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.receipt_seq
    START WITH 100001
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    id bigint NOT NULL,
    invoice_id bigint NOT NULL,
    amount numeric(12,2) NOT NULL,
    mode text NOT NULL,
    reference text,
    receipt_no text DEFAULT ((('RCP-'::text || to_char(now(), 'YYYYMM'::text)) || '-'::text) || nextval('public.receipt_seq'::regclass)) NOT NULL,
    collected_by uuid,
    verified boolean DEFAULT false NOT NULL,
    verified_by uuid,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT payments_mode_check CHECK ((mode = ANY (ARRAY['cash'::text, 'card'::text, 'upi'::text, 'cheque'::text, 'online'::text])))
);


--
-- Name: payments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payments_id_seq OWNED BY public.payments.id;


--
-- Name: payroll_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payroll_runs (
    id integer NOT NULL,
    month character(7) NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT payroll_runs_month_check CHECK ((month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT payroll_runs_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])))
);


--
-- Name: payroll_runs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payroll_runs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payroll_runs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payroll_runs_id_seq OWNED BY public.payroll_runs.id;


--
-- Name: payslips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payslips (
    id bigint NOT NULL,
    run_id integer NOT NULL,
    professor_id uuid NOT NULL,
    rank_name text,
    basic numeric(12,2) NOT NULL,
    hra numeric(12,2) NOT NULL,
    da numeric(12,2) NOT NULL,
    other_allowance numeric(12,2) NOT NULL,
    pf numeric(12,2) NOT NULL,
    tax numeric(12,2) NOT NULL,
    other_deduction numeric(12,2) NOT NULL,
    pf_percent numeric(5,2) NOT NULL,
    tax_percent numeric(5,2) NOT NULL,
    lop_days numeric(4,1) DEFAULT 0 NOT NULL,
    bonus numeric(12,2) DEFAULT 0 NOT NULL,
    adhoc_deduction numeric(12,2) DEFAULT 0 NOT NULL,
    note text,
    gross numeric(12,2) NOT NULL,
    deductions numeric(12,2) NOT NULL,
    net numeric(12,2) NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    paid_at timestamp with time zone,
    paid_by uuid,
    payment_mode text,
    reference text,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payslips_adhoc_deduction_check CHECK ((adhoc_deduction >= (0)::numeric)),
    CONSTRAINT payslips_bonus_check CHECK ((bonus >= (0)::numeric)),
    CONSTRAINT payslips_lop_days_check CHECK (((lop_days >= (0)::numeric) AND (lop_days <= (31)::numeric))),
    CONSTRAINT payslips_net_check CHECK ((net >= (0)::numeric)),
    CONSTRAINT payslips_payment_mode_check CHECK ((payment_mode = ANY (ARRAY['bank_transfer'::text, 'cash'::text, 'cheque'::text, 'upi'::text]))),
    CONSTRAINT payslips_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text])))
);


--
-- Name: payslips_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.payslips_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: payslips_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.payslips_id_seq OWNED BY public.payslips.id;


--
-- Name: placement_applications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.placement_applications (
    id bigint NOT NULL,
    drive_id integer NOT NULL,
    student_id uuid NOT NULL,
    status text DEFAULT 'applied'::text NOT NULL,
    note text,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT placement_applications_status_check CHECK ((status = ANY (ARRAY['applied'::text, 'shortlisted'::text, 'interviewed'::text, 'selected'::text, 'rejected'::text, 'withdrawn'::text])))
);


--
-- Name: placement_applications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.placement_applications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: placement_applications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.placement_applications_id_seq OWNED BY public.placement_applications.id;


--
-- Name: placement_drives; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.placement_drives (
    id integer NOT NULL,
    company_id integer NOT NULL,
    title text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    ctc_lpa numeric(6,2) NOT NULL,
    location text,
    min_cgpa numeric(4,2) DEFAULT 0 NOT NULL,
    min_attendance numeric(5,2) DEFAULT 0 NOT NULL,
    max_backlogs smallint DEFAULT 0 NOT NULL,
    min_semester smallint DEFAULT 1 NOT NULL,
    dept_ids integer[] DEFAULT '{}'::integer[] NOT NULL,
    deadline timestamp with time zone NOT NULL,
    drive_date date,
    status text DEFAULT 'open'::text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT placement_drives_ctc_lpa_check CHECK ((ctc_lpa >= (0)::numeric)),
    CONSTRAINT placement_drives_max_backlogs_check CHECK ((max_backlogs >= 0)),
    CONSTRAINT placement_drives_min_attendance_check CHECK (((min_attendance >= (0)::numeric) AND (min_attendance <= (100)::numeric))),
    CONSTRAINT placement_drives_min_cgpa_check CHECK (((min_cgpa >= (0)::numeric) AND (min_cgpa <= (10)::numeric))),
    CONSTRAINT placement_drives_status_check CHECK ((status = ANY (ARRAY['open'::text, 'closed'::text])))
);


--
-- Name: placement_drives_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.placement_drives_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: placement_drives_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.placement_drives_id_seq OWNED BY public.placement_drives.id;


--
-- Name: professor_availability; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.professor_availability (
    professor_id uuid NOT NULL,
    weekday smallint NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    CONSTRAINT professor_availability_check CHECK ((end_time > start_time)),
    CONSTRAINT professor_availability_weekday_check CHECK (((weekday >= 0) AND (weekday <= 6)))
);


--
-- Name: professor_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.professor_profiles (
    user_id uuid NOT NULL,
    dept_id integer NOT NULL,
    designation text,
    cabin_id integer,
    rank_id integer,
    joining_date date DEFAULT CURRENT_DATE NOT NULL
);


--
-- Name: programs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.programs (
    id integer NOT NULL,
    dept_id integer NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    duration_semesters smallint DEFAULT 8 NOT NULL,
    total_credits smallint DEFAULT 160 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    CONSTRAINT programs_duration_semesters_check CHECK (((duration_semesters >= 1) AND (duration_semesters <= 12))),
    CONSTRAINT programs_total_credits_check CHECK ((total_credits > 0))
);


--
-- Name: programs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.programs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: programs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.programs_id_seq OWNED BY public.programs.id;


--
-- Name: promotion_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotion_settings (
    id boolean DEFAULT true NOT NULL,
    max_failed smallint DEFAULT 2 NOT NULL,
    CONSTRAINT promotion_settings_id_check CHECK (id),
    CONSTRAINT promotion_settings_max_failed_check CHECK (((max_failed >= 0) AND (max_failed <= 20)))
);


--
-- Name: promotions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotions (
    id bigint NOT NULL,
    student_id uuid NOT NULL,
    from_semester smallint NOT NULL,
    to_semester smallint NOT NULL,
    action text NOT NULL,
    failed text[] DEFAULT '{}'::text[] NOT NULL,
    spi numeric(4,2),
    reason text,
    decided_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    seen_at timestamp with time zone,
    CONSTRAINT promotions_action_check CHECK ((action = ANY (ARRAY['promoted'::text, 'graduated'::text, 'detained'::text, 'demoted'::text]))),
    CONSTRAINT promotions_reason_check CHECK (((reason IS NULL) OR (length(reason) <= 200)))
);


--
-- Name: promotions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.promotions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: promotions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.promotions_id_seq OWNED BY public.promotions.id;


--
-- Name: recovery_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recovery_codes (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    code_hash text NOT NULL,
    used_at timestamp with time zone
);


--
-- Name: recovery_codes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.recovery_codes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: recovery_codes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.recovery_codes_id_seq OWNED BY public.recovery_codes.id;


--
-- Name: registration_windows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.registration_windows (
    id integer NOT NULL,
    name text NOT NULL,
    dept_id integer,
    semester smallint,
    opens_at timestamp with time zone NOT NULL,
    closes_at timestamp with time zone NOT NULL,
    min_credits numeric(4,1) DEFAULT 0 NOT NULL,
    max_credits numeric(4,1) DEFAULT 30 NOT NULL,
    created_by uuid,
    CONSTRAINT registration_windows_check CHECK ((closes_at > opens_at)),
    CONSTRAINT registration_windows_semester_check CHECK (((semester >= 1) AND (semester <= 12)))
);


--
-- Name: registration_windows_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.registration_windows_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: registration_windows_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.registration_windows_id_seq OWNED BY public.registration_windows.id;


--
-- Name: registrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.registrations (
    id bigint NOT NULL,
    student_id uuid NOT NULL,
    subject_id integer NOT NULL,
    window_id integer,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT registrations_status_check CHECK ((status = ANY (ARRAY['registered'::text, 'waitlisted'::text])))
);


--
-- Name: registrations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.registrations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: registrations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.registrations_id_seq OWNED BY public.registrations.id;


--
-- Name: rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rooms (
    id integer NOT NULL,
    name text NOT NULL,
    capacity integer DEFAULT 60 NOT NULL,
    CONSTRAINT rooms_capacity_check CHECK ((capacity > 0))
);


--
-- Name: rooms_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.rooms_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: rooms_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.rooms_id_seq OWNED BY public.rooms.id;


--
-- Name: route_stops; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.route_stops (
    id integer NOT NULL,
    route_id integer NOT NULL,
    seq smallint NOT NULL,
    name text NOT NULL,
    pickup_time time without time zone NOT NULL
);


--
-- Name: route_stops_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.route_stops_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: route_stops_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.route_stops_id_seq OWNED BY public.route_stops.id;


--
-- Name: salary_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.salary_revisions (
    id bigint NOT NULL,
    professor_id uuid NOT NULL,
    old_values jsonb,
    new_values jsonb NOT NULL,
    reason text NOT NULL,
    changed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT salary_revisions_reason_check CHECK ((length(reason) >= 5))
);


--
-- Name: salary_revisions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.salary_revisions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: salary_revisions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.salary_revisions_id_seq OWNED BY public.salary_revisions.id;


--
-- Name: salary_structures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.salary_structures (
    professor_id uuid NOT NULL,
    basic numeric(12,2) NOT NULL,
    hra numeric(12,2) DEFAULT 0 NOT NULL,
    da numeric(12,2) DEFAULT 0 NOT NULL,
    other_allowance numeric(12,2) DEFAULT 0 NOT NULL,
    pf_percent numeric(5,2) DEFAULT 12 NOT NULL,
    tax_percent numeric(5,2) DEFAULT 0 NOT NULL,
    other_deduction numeric(12,2) DEFAULT 0 NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT salary_structures_basic_check CHECK ((basic >= (0)::numeric)),
    CONSTRAINT salary_structures_da_check CHECK ((da >= (0)::numeric)),
    CONSTRAINT salary_structures_hra_check CHECK ((hra >= (0)::numeric)),
    CONSTRAINT salary_structures_other_allowance_check CHECK ((other_allowance >= (0)::numeric)),
    CONSTRAINT salary_structures_other_deduction_check CHECK ((other_deduction >= (0)::numeric)),
    CONSTRAINT salary_structures_pf_percent_check CHECK (((pf_percent >= (0)::numeric) AND (pf_percent <= (100)::numeric))),
    CONSTRAINT salary_structures_tax_percent_check CHECK (((tax_percent >= (0)::numeric) AND (tax_percent <= (60)::numeric)))
);


--
-- Name: seat_allocations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seat_allocations (
    exam_id integer NOT NULL,
    hall_id integer NOT NULL,
    seat_row smallint NOT NULL,
    seat_col smallint NOT NULL,
    student_id uuid NOT NULL,
    CONSTRAINT seat_allocations_seat_col_check CHECK ((seat_col >= 1)),
    CONSTRAINT seat_allocations_seat_row_check CHECK ((seat_row >= 1))
);


--
-- Name: semester_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.semester_plans (
    id integer NOT NULL,
    dept_id integer NOT NULL,
    semester smallint NOT NULL,
    title text,
    CONSTRAINT semester_plans_semester_check CHECK (((semester >= 1) AND (semester <= 12)))
);


--
-- Name: semester_plans_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.semester_plans_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: semester_plans_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.semester_plans_id_seq OWNED BY public.semester_plans.id;


--
-- Name: site_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.site_settings (
    key text NOT NULL,
    value jsonb NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: staff_directory; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.staff_directory AS
 SELECT professor_profiles.user_id,
    'faculty'::text AS staff_type,
    professor_profiles.dept_id,
    professor_profiles.rank_id,
    professor_profiles.joining_date,
    professor_profiles.designation
   FROM public.professor_profiles
UNION ALL
 SELECT lab_assistant_profiles.user_id,
    'lab'::text AS staff_type,
    lab_assistant_profiles.dept_id,
    lab_assistant_profiles.rank_id,
    lab_assistant_profiles.joining_date,
    lab_assistant_profiles.designation
   FROM public.lab_assistant_profiles;


--
-- Name: student_details; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_details (
    student_id uuid NOT NULL,
    name_12th text,
    name_aadhaar text,
    aadhaar_enc text,
    aadhaar_last4 character(4),
    height_cm numeric(5,1),
    weight_kg numeric(5,1),
    medical_history text,
    phone_2 text,
    email_2 text,
    local_address text,
    transport text,
    emergency_contact text,
    father jsonb DEFAULT '{}'::jsonb NOT NULL,
    mother jsonb DEFAULT '{}'::jsonb NOT NULL,
    guardian jsonb DEFAULT '{}'::jsonb NOT NULL,
    declaration_at timestamp with time zone,
    completed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    draft jsonb,
    CONSTRAINT student_details_height_cm_check CHECK (((height_cm IS NULL) OR ((height_cm >= (100)::numeric) AND (height_cm <= (230)::numeric)))),
    CONSTRAINT student_details_local_address_check CHECK (((local_address IS NULL) OR (length(local_address) <= 300))),
    CONSTRAINT student_details_medical_history_check CHECK (((medical_history IS NULL) OR (length(medical_history) <= 500))),
    CONSTRAINT student_details_transport_check CHECK (((transport IS NULL) OR (transport = ANY (ARRAY['college_bus'::text, 'public_transport'::text, 'two_wheeler'::text, 'car'::text, 'walk_cycle'::text])))),
    CONSTRAINT student_details_weight_kg_check CHECK (((weight_kg IS NULL) OR ((weight_kg >= (25)::numeric) AND (weight_kg <= (250)::numeric))))
);


--
-- Name: student_info_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_info_requests (
    id bigint NOT NULL,
    requester_id uuid NOT NULL,
    student_id uuid NOT NULL,
    division_id integer,
    fields text[] NOT NULL,
    reason text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    decided_by uuid,
    decided_at timestamp with time zone,
    expires_at timestamp with time zone,
    decision_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT student_info_requests_fields_check CHECK (((cardinality(fields) > 0) AND (fields <@ ARRAY['contact'::text, 'guardian'::text, 'address'::text, 'photo'::text, 'academics'::text]))),
    CONSTRAINT student_info_requests_reason_check CHECK ((length(reason) >= 5)),
    CONSTRAINT student_info_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'denied'::text, 'revoked'::text])))
);


--
-- Name: student_info_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.student_info_requests_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: student_info_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.student_info_requests_id_seq OWNED BY public.student_info_requests.id;


--
-- Name: student_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_profiles (
    user_id uuid NOT NULL,
    enrollment_no text NOT NULL,
    dept_id integer NOT NULL,
    semester smallint NOT NULL,
    batch_year smallint NOT NULL,
    dob date,
    guardian_name text,
    guardian_phone text,
    address text,
    blood_group text,
    id_proof_url text,
    division_id integer,
    gender text,
    resume_url text,
    program_id integer,
    academic_remark text,
    detained boolean DEFAULT false NOT NULL,
    detained_at timestamp with time zone,
    detained_note text,
    graduated_at timestamp with time zone,
    CONSTRAINT student_profiles_academic_remark_check CHECK (((academic_remark IS NULL) OR (length(academic_remark) <= 200))),
    CONSTRAINT student_profiles_batch_year_check CHECK (((batch_year >= 1990) AND (batch_year <= 2100))),
    CONSTRAINT student_profiles_detained_note_check CHECK (((detained_note IS NULL) OR (length(detained_note) <= 200))),
    CONSTRAINT student_profiles_gender_check CHECK ((gender = ANY (ARRAY['male'::text, 'female'::text, 'other'::text]))),
    CONSTRAINT student_profiles_semester_check CHECK (((semester >= 1) AND (semester <= 12)))
);


--
-- Name: student_semester_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.student_semester_history (
    student_id uuid NOT NULL,
    semester smallint NOT NULL,
    academic_year text NOT NULL,
    division_name text,
    mentor_id uuid,
    CONSTRAINT student_semester_history_semester_check CHECK (((semester >= 1) AND (semester <= 12)))
);


--
-- Name: subject_division_professors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subject_division_professors (
    subject_id integer NOT NULL,
    division_id integer NOT NULL,
    professor_id uuid NOT NULL,
    assigned_by uuid
);


--
-- Name: subject_prerequisites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subject_prerequisites (
    subject_id integer NOT NULL,
    requires_id integer NOT NULL,
    CONSTRAINT subject_prerequisites_check CHECK ((subject_id <> requires_id))
);


--
-- Name: subjects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subjects (
    id integer NOT NULL,
    dept_id integer NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    semester smallint NOT NULL,
    credits numeric(3,1) DEFAULT 3 NOT NULL,
    professor_id uuid,
    weekly_periods smallint DEFAULT 3 NOT NULL,
    kind text DEFAULT 'core'::text NOT NULL,
    max_seats integer,
    taught_by uuid,
    group_id integer,
    syllabus_url text,
    l_hours smallint,
    t_hours smallint,
    p_hours smallint,
    scheme jsonb,
    CONSTRAINT subjects_credits_check CHECK (((credits > (0)::numeric) AND (credits <= (12)::numeric))),
    CONSTRAINT subjects_kind_check CHECK ((kind = ANY (ARRAY['core'::text, 'elective'::text]))),
    CONSTRAINT subjects_l_hours_check CHECK (((l_hours IS NULL) OR ((l_hours >= 0) AND (l_hours <= 40)))),
    CONSTRAINT subjects_max_seats_check CHECK ((max_seats > 0)),
    CONSTRAINT subjects_p_hours_check CHECK (((p_hours IS NULL) OR ((p_hours >= 0) AND (p_hours <= 40)))),
    CONSTRAINT subjects_semester_check CHECK (((semester >= 1) AND (semester <= 12))),
    CONSTRAINT subjects_syllabus_url_check CHECK (((syllabus_url IS NULL) OR ((length(syllabus_url) <= 400) AND (syllabus_url ~ '^https://'::text)))),
    CONSTRAINT subjects_t_hours_check CHECK (((t_hours IS NULL) OR ((t_hours >= 0) AND (t_hours <= 40)))),
    CONSTRAINT subjects_weekly_periods_check CHECK (((weekly_periods >= 0) AND (weekly_periods <= 12)))
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    role text NOT NULL,
    login_id text NOT NULL,
    email text,
    full_name text NOT NULL,
    phone text,
    photo_url text,
    password_hash text NOT NULL,
    must_change_password boolean DEFAULT true NOT NULL,
    token_version integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    failed_logins integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    created_by uuid,
    verified_by uuid,
    verified_at timestamp with time zone,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    totp_secret text,
    totp_enabled boolean DEFAULT false NOT NULL,
    totp_last_step bigint,
    CONSTRAINT users_full_name_check CHECK (((length(full_name) >= 2) AND (length(full_name) <= 120))),
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'professor'::text, 'student'::text, 'accountant'::text, 'lab_assistant'::text, 'parent'::text]))),
    CONSTRAINT users_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'suspended'::text])))
);


--
-- Name: subject_roster; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.subject_roster AS
 SELECT s.id AS subject_id,
    sp.user_id AS student_id
   FROM ((public.subjects s
     JOIN public.student_profiles sp ON (((sp.dept_id = s.dept_id) AND (sp.semester = s.semester))))
     JOIN public.users u ON (((u.id = sp.user_id) AND (u.status = 'active'::text))))
  WHERE (s.kind = 'core'::text)
UNION ALL
 SELECT r.subject_id,
    r.student_id
   FROM (public.registrations r
     JOIN public.users u ON (((u.id = r.student_id) AND (u.status = 'active'::text))))
  WHERE (r.status = 'registered'::text);


--
-- Name: subject_teachers; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.subject_teachers AS
 SELECT s.id AS subject_id,
    dv.id AS division_id,
    COALESCE(a.professor_id, s.professor_id) AS professor_id
   FROM ((public.subjects s
     JOIN public.divisions dv ON (((dv.dept_id = s.dept_id) AND (dv.semester = s.semester))))
     LEFT JOIN public.subject_division_professors a ON (((a.subject_id = s.id) AND (a.division_id = dv.id))))
  WHERE (COALESCE(a.professor_id, s.professor_id) IS NOT NULL);


--
-- Name: subjects_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.subjects_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: subjects_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.subjects_id_seq OWNED BY public.subjects.id;


--
-- Name: substitutions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.substitutions (
    id bigint NOT NULL,
    slot_id bigint NOT NULL,
    on_date date NOT NULL,
    period smallint NOT NULL,
    original_professor_id uuid NOT NULL,
    substitute_professor_id uuid NOT NULL,
    absence_id integer,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT substitutions_check CHECK ((original_professor_id <> substitute_professor_id))
);


--
-- Name: substitutions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.substitutions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: substitutions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.substitutions_id_seq OWNED BY public.substitutions.id;


--
-- Name: timetable_permissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.timetable_permissions (
    id integer NOT NULL,
    professor_id uuid NOT NULL,
    dept_id integer,
    granted_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: timetable_permissions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.timetable_permissions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: timetable_permissions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.timetable_permissions_id_seq OWNED BY public.timetable_permissions.id;


--
-- Name: timetable_slots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.timetable_slots (
    id bigint NOT NULL,
    division_id integer NOT NULL,
    weekday smallint NOT NULL,
    period smallint NOT NULL,
    subject_id integer NOT NULL,
    professor_id uuid NOT NULL,
    room_id integer,
    locked boolean DEFAULT false NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT timetable_slots_period_check CHECK (((period >= 1) AND (period <= 20))),
    CONSTRAINT timetable_slots_weekday_check CHECK (((weekday >= 0) AND (weekday <= 6)))
);


--
-- Name: timetable_slots_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.timetable_slots_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: timetable_slots_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.timetable_slots_id_seq OWNED BY public.timetable_slots.id;


--
-- Name: transport_passes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.transport_passes (
    id integer NOT NULL,
    student_id uuid NOT NULL,
    route_id integer NOT NULL,
    stop_id integer NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    invoice_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT transport_passes_status_check CHECK ((status = ANY (ARRAY['active'::text, 'cancelled'::text])))
);


--
-- Name: transport_passes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.transport_passes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: transport_passes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.transport_passes_id_seq OWNED BY public.transport_passes.id;


--
-- Name: transport_routes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.transport_routes (
    id integer NOT NULL,
    name text NOT NULL,
    vehicle_no text,
    driver_name text,
    driver_phone text,
    capacity smallint DEFAULT 40 NOT NULL,
    fee_per_semester numeric(12,2) DEFAULT 0 NOT NULL,
    CONSTRAINT transport_routes_capacity_check CHECK ((capacity > 0)),
    CONSTRAINT transport_routes_fee_per_semester_check CHECK ((fee_per_semester >= (0)::numeric))
);


--
-- Name: transport_routes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.transport_routes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: transport_routes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.transport_routes_id_seq OWNED BY public.transport_routes.id;


--
-- Name: absences id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absences ALTER COLUMN id SET DEFAULT nextval('public.absences_id_seq'::regclass);


--
-- Name: academic_terms id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_terms ALTER COLUMN id SET DEFAULT nextval('public.academic_terms_id_seq'::regclass);


--
-- Name: ai_usage id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_usage ALTER COLUMN id SET DEFAULT nextval('public.ai_usage_id_seq'::regclass);


--
-- Name: attendance_sessions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_sessions ALTER COLUMN id SET DEFAULT nextval('public.attendance_sessions_id_seq'::regclass);


--
-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


--
-- Name: book_loans id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_loans ALTER COLUMN id SET DEFAULT nextval('public.book_loans_id_seq'::regclass);


--
-- Name: books id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books ALTER COLUMN id SET DEFAULT nextval('public.books_id_seq'::regclass);


--
-- Name: cabin_hours id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cabin_hours ALTER COLUMN id SET DEFAULT nextval('public.cabin_hours_id_seq'::regclass);


--
-- Name: cabins id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cabins ALTER COLUMN id SET DEFAULT nextval('public.cabins_id_seq'::regclass);


--
-- Name: companies id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies ALTER COLUMN id SET DEFAULT nextval('public.companies_id_seq'::regclass);


--
-- Name: departments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments ALTER COLUMN id SET DEFAULT nextval('public.departments_id_seq'::regclass);


--
-- Name: division_access_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.division_access_requests ALTER COLUMN id SET DEFAULT nextval('public.division_access_requests_id_seq'::regclass);


--
-- Name: divisions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions ALTER COLUMN id SET DEFAULT nextval('public.divisions_id_seq'::regclass);


--
-- Name: elective_groups id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.elective_groups ALTER COLUMN id SET DEFAULT nextval('public.elective_groups_id_seq'::regclass);


--
-- Name: exam_halls id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_halls ALTER COLUMN id SET DEFAULT nextval('public.exam_halls_id_seq'::regclass);


--
-- Name: exams id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exams ALTER COLUMN id SET DEFAULT nextval('public.exams_id_seq'::regclass);


--
-- Name: faculty_ranks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.faculty_ranks ALTER COLUMN id SET DEFAULT nextval('public.faculty_ranks_id_seq'::regclass);


--
-- Name: fee_invoices id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_invoices ALTER COLUMN id SET DEFAULT nextval('public.fee_invoices_id_seq'::regclass);


--
-- Name: fee_structures id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_structures ALTER COLUMN id SET DEFAULT nextval('public.fee_structures_id_seq'::regclass);


--
-- Name: fee_templates id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_templates ALTER COLUMN id SET DEFAULT nextval('public.fee_templates_id_seq'::regclass);


--
-- Name: hostel_allocations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_allocations ALTER COLUMN id SET DEFAULT nextval('public.hostel_allocations_id_seq'::regclass);


--
-- Name: hostel_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_requests ALTER COLUMN id SET DEFAULT nextval('public.hostel_requests_id_seq'::regclass);


--
-- Name: hostel_rooms id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_rooms ALTER COLUMN id SET DEFAULT nextval('public.hostel_rooms_id_seq'::regclass);


--
-- Name: hostels id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostels ALTER COLUMN id SET DEFAULT nextval('public.hostels_id_seq'::regclass);


--
-- Name: increment_cycles id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.increment_cycles ALTER COLUMN id SET DEFAULT nextval('public.increment_cycles_id_seq'::regclass);


--
-- Name: module_access id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_access ALTER COLUMN id SET DEFAULT nextval('public.module_access_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: outbox id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox ALTER COLUMN id SET DEFAULT nextval('public.outbox_id_seq'::regclass);


--
-- Name: payment_orders id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders ALTER COLUMN id SET DEFAULT nextval('public.payment_orders_id_seq'::regclass);


--
-- Name: payments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments ALTER COLUMN id SET DEFAULT nextval('public.payments_id_seq'::regclass);


--
-- Name: payroll_runs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_runs ALTER COLUMN id SET DEFAULT nextval('public.payroll_runs_id_seq'::regclass);


--
-- Name: payslips id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payslips ALTER COLUMN id SET DEFAULT nextval('public.payslips_id_seq'::regclass);


--
-- Name: placement_applications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_applications ALTER COLUMN id SET DEFAULT nextval('public.placement_applications_id_seq'::regclass);


--
-- Name: placement_drives id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_drives ALTER COLUMN id SET DEFAULT nextval('public.placement_drives_id_seq'::regclass);


--
-- Name: programs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.programs ALTER COLUMN id SET DEFAULT nextval('public.programs_id_seq'::regclass);


--
-- Name: promotions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotions ALTER COLUMN id SET DEFAULT nextval('public.promotions_id_seq'::regclass);


--
-- Name: recovery_codes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_codes ALTER COLUMN id SET DEFAULT nextval('public.recovery_codes_id_seq'::regclass);


--
-- Name: registration_windows id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_windows ALTER COLUMN id SET DEFAULT nextval('public.registration_windows_id_seq'::regclass);


--
-- Name: registrations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registrations ALTER COLUMN id SET DEFAULT nextval('public.registrations_id_seq'::regclass);


--
-- Name: rooms id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms ALTER COLUMN id SET DEFAULT nextval('public.rooms_id_seq'::regclass);


--
-- Name: route_stops id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_stops ALTER COLUMN id SET DEFAULT nextval('public.route_stops_id_seq'::regclass);


--
-- Name: salary_revisions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_revisions ALTER COLUMN id SET DEFAULT nextval('public.salary_revisions_id_seq'::regclass);


--
-- Name: semester_plans id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.semester_plans ALTER COLUMN id SET DEFAULT nextval('public.semester_plans_id_seq'::regclass);


--
-- Name: student_info_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_info_requests ALTER COLUMN id SET DEFAULT nextval('public.student_info_requests_id_seq'::regclass);


--
-- Name: subjects id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects ALTER COLUMN id SET DEFAULT nextval('public.subjects_id_seq'::regclass);


--
-- Name: substitutions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions ALTER COLUMN id SET DEFAULT nextval('public.substitutions_id_seq'::regclass);


--
-- Name: timetable_permissions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_permissions ALTER COLUMN id SET DEFAULT nextval('public.timetable_permissions_id_seq'::regclass);


--
-- Name: timetable_slots id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots ALTER COLUMN id SET DEFAULT nextval('public.timetable_slots_id_seq'::regclass);


--
-- Name: transport_passes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_passes ALTER COLUMN id SET DEFAULT nextval('public.transport_passes_id_seq'::regclass);


--
-- Name: transport_routes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_routes ALTER COLUMN id SET DEFAULT nextval('public.transport_routes_id_seq'::regclass);


--
-- Name: absences absences_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absences
    ADD CONSTRAINT absences_pkey PRIMARY KEY (id);


--
-- Name: academic_terms academic_terms_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_terms
    ADD CONSTRAINT academic_terms_name_key UNIQUE (name);


--
-- Name: academic_terms academic_terms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_terms
    ADD CONSTRAINT academic_terms_pkey PRIMARY KEY (id);


--
-- Name: ai_usage ai_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_usage
    ADD CONSTRAINT ai_usage_pkey PRIMARY KEY (id);


--
-- Name: attendance_records attendance_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_pkey PRIMARY KEY (session_id, student_id);


--
-- Name: attendance_sessions attendance_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: book_loans book_loans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_loans
    ADD CONSTRAINT book_loans_pkey PRIMARY KEY (id);


--
-- Name: books books_isbn_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_isbn_key UNIQUE (isbn);


--
-- Name: books books_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_pkey PRIMARY KEY (id);


--
-- Name: cabin_hours cabin_hours_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cabin_hours
    ADD CONSTRAINT cabin_hours_pkey PRIMARY KEY (id);


--
-- Name: cabins cabins_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cabins
    ADD CONSTRAINT cabins_name_key UNIQUE (name);


--
-- Name: cabins cabins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cabins
    ADD CONSTRAINT cabins_pkey PRIMARY KEY (id);


--
-- Name: companies companies_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_name_key UNIQUE (name);


--
-- Name: companies companies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_pkey PRIMARY KEY (id);


--
-- Name: departments departments_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_code_key UNIQUE (code);


--
-- Name: departments departments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_pkey PRIMARY KEY (id);


--
-- Name: division_access_requests division_access_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.division_access_requests
    ADD CONSTRAINT division_access_requests_pkey PRIMARY KEY (id);


--
-- Name: divisions divisions_dept_id_semester_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions
    ADD CONSTRAINT divisions_dept_id_semester_name_key UNIQUE (dept_id, semester, name);


--
-- Name: divisions divisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions
    ADD CONSTRAINT divisions_pkey PRIMARY KEY (id);


--
-- Name: elective_groups elective_groups_dept_id_semester_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.elective_groups
    ADD CONSTRAINT elective_groups_dept_id_semester_name_key UNIQUE (dept_id, semester, name);


--
-- Name: elective_groups elective_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.elective_groups
    ADD CONSTRAINT elective_groups_pkey PRIMARY KEY (id);


--
-- Name: enrollment_counters enrollment_counters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollment_counters
    ADD CONSTRAINT enrollment_counters_pkey PRIMARY KEY (dept_id, year);


--
-- Name: exam_duties exam_duties_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_duties
    ADD CONSTRAINT exam_duties_pkey PRIMARY KEY (exam_id, hall_id, professor_id);


--
-- Name: exam_halls exam_halls_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_halls
    ADD CONSTRAINT exam_halls_name_key UNIQUE (name);


--
-- Name: exam_halls exam_halls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_halls
    ADD CONSTRAINT exam_halls_pkey PRIMARY KEY (id);


--
-- Name: exams exams_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exams
    ADD CONSTRAINT exams_pkey PRIMARY KEY (id);


--
-- Name: exams exams_subject_id_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exams
    ADD CONSTRAINT exams_subject_id_name_key UNIQUE (subject_id, name);


--
-- Name: faculty_ranks faculty_ranks_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.faculty_ranks
    ADD CONSTRAINT faculty_ranks_name_key UNIQUE (name);


--
-- Name: faculty_ranks faculty_ranks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.faculty_ranks
    ADD CONSTRAINT faculty_ranks_pkey PRIMARY KEY (id);


--
-- Name: fee_invoices fee_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_invoices
    ADD CONSTRAINT fee_invoices_pkey PRIMARY KEY (id);


--
-- Name: fee_invoices fee_invoices_student_id_structure_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_invoices
    ADD CONSTRAINT fee_invoices_student_id_structure_id_key UNIQUE (student_id, structure_id);


--
-- Name: fee_structures fee_structures_name_dept_id_semester_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_structures
    ADD CONSTRAINT fee_structures_name_dept_id_semester_key UNIQUE (name, dept_id, semester);


--
-- Name: fee_structures fee_structures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_structures
    ADD CONSTRAINT fee_structures_pkey PRIMARY KEY (id);


--
-- Name: fee_templates fee_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_templates
    ADD CONSTRAINT fee_templates_pkey PRIMARY KEY (id);


--
-- Name: hostel_allocations hostel_allocations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_allocations
    ADD CONSTRAINT hostel_allocations_pkey PRIMARY KEY (id);


--
-- Name: hostel_requests hostel_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_requests
    ADD CONSTRAINT hostel_requests_pkey PRIMARY KEY (id);


--
-- Name: hostel_rooms hostel_rooms_hostel_id_room_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_rooms
    ADD CONSTRAINT hostel_rooms_hostel_id_room_no_key UNIQUE (hostel_id, room_no);


--
-- Name: hostel_rooms hostel_rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_rooms
    ADD CONSTRAINT hostel_rooms_pkey PRIMARY KEY (id);


--
-- Name: hostels hostels_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostels
    ADD CONSTRAINT hostels_name_key UNIQUE (name);


--
-- Name: hostels hostels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostels
    ADD CONSTRAINT hostels_pkey PRIMARY KEY (id);


--
-- Name: idempotency_keys idempotency_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_pkey PRIMARY KEY (user_id, key);


--
-- Name: increment_cycles increment_cycles_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.increment_cycles
    ADD CONSTRAINT increment_cycles_name_key UNIQUE (name);


--
-- Name: increment_cycles increment_cycles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.increment_cycles
    ADD CONSTRAINT increment_cycles_pkey PRIMARY KEY (id);


--
-- Name: increment_log increment_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.increment_log
    ADD CONSTRAINT increment_log_pkey PRIMARY KEY (cycle_id, user_id);


--
-- Name: lab_assistant_profiles lab_assistant_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_assistant_profiles
    ADD CONSTRAINT lab_assistant_profiles_pkey PRIMARY KEY (user_id);


--
-- Name: marks marks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marks
    ADD CONSTRAINT marks_pkey PRIMARY KEY (exam_id, student_id);


--
-- Name: module_access module_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_access
    ADD CONSTRAINT module_access_pkey PRIMARY KEY (id);


--
-- Name: module_access module_access_user_id_module_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_access
    ADD CONSTRAINT module_access_user_id_module_key UNIQUE (user_id, module);


--
-- Name: notification_prefs notification_prefs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_prefs
    ADD CONSTRAINT notification_prefs_pkey PRIMARY KEY (user_id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: outbox outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox
    ADD CONSTRAINT outbox_pkey PRIMARY KEY (id);


--
-- Name: parent_links parent_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_links
    ADD CONSTRAINT parent_links_pkey PRIMARY KEY (parent_id, student_id);


--
-- Name: payment_orders payment_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders
    ADD CONSTRAINT payment_orders_pkey PRIMARY KEY (id);


--
-- Name: payment_orders payment_orders_provider_provider_order_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders
    ADD CONSTRAINT payment_orders_provider_provider_order_id_key UNIQUE (provider, provider_order_id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: payments payments_receipt_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_receipt_no_key UNIQUE (receipt_no);


--
-- Name: payroll_runs payroll_runs_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_runs
    ADD CONSTRAINT payroll_runs_month_key UNIQUE (month);


--
-- Name: payroll_runs payroll_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_runs
    ADD CONSTRAINT payroll_runs_pkey PRIMARY KEY (id);


--
-- Name: payslips payslips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payslips
    ADD CONSTRAINT payslips_pkey PRIMARY KEY (id);


--
-- Name: payslips payslips_run_id_professor_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payslips
    ADD CONSTRAINT payslips_run_id_professor_id_key UNIQUE (run_id, professor_id);


--
-- Name: placement_applications placement_applications_drive_id_student_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_applications
    ADD CONSTRAINT placement_applications_drive_id_student_id_key UNIQUE (drive_id, student_id);


--
-- Name: placement_applications placement_applications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_applications
    ADD CONSTRAINT placement_applications_pkey PRIMARY KEY (id);


--
-- Name: placement_drives placement_drives_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_drives
    ADD CONSTRAINT placement_drives_pkey PRIMARY KEY (id);


--
-- Name: professor_availability professor_availability_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professor_availability
    ADD CONSTRAINT professor_availability_pkey PRIMARY KEY (professor_id, weekday);


--
-- Name: professor_profiles professor_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professor_profiles
    ADD CONSTRAINT professor_profiles_pkey PRIMARY KEY (user_id);


--
-- Name: programs programs_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.programs
    ADD CONSTRAINT programs_code_key UNIQUE (code);


--
-- Name: programs programs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.programs
    ADD CONSTRAINT programs_pkey PRIMARY KEY (id);


--
-- Name: promotion_settings promotion_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_settings
    ADD CONSTRAINT promotion_settings_pkey PRIMARY KEY (id);


--
-- Name: promotions promotions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotions
    ADD CONSTRAINT promotions_pkey PRIMARY KEY (id);


--
-- Name: recovery_codes recovery_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_codes
    ADD CONSTRAINT recovery_codes_pkey PRIMARY KEY (id);


--
-- Name: registration_windows registration_windows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_windows
    ADD CONSTRAINT registration_windows_pkey PRIMARY KEY (id);


--
-- Name: registrations registrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registrations
    ADD CONSTRAINT registrations_pkey PRIMARY KEY (id);


--
-- Name: registrations registrations_student_id_subject_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registrations
    ADD CONSTRAINT registrations_student_id_subject_id_key UNIQUE (student_id, subject_id);


--
-- Name: rooms rooms_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_name_key UNIQUE (name);


--
-- Name: rooms rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_pkey PRIMARY KEY (id);


--
-- Name: route_stops route_stops_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_stops
    ADD CONSTRAINT route_stops_pkey PRIMARY KEY (id);


--
-- Name: route_stops route_stops_route_id_seq_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_stops
    ADD CONSTRAINT route_stops_route_id_seq_key UNIQUE (route_id, seq);


--
-- Name: salary_revisions salary_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_revisions
    ADD CONSTRAINT salary_revisions_pkey PRIMARY KEY (id);


--
-- Name: salary_structures salary_structures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_structures
    ADD CONSTRAINT salary_structures_pkey PRIMARY KEY (professor_id);


--
-- Name: seat_allocations seat_allocations_exam_id_student_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_allocations
    ADD CONSTRAINT seat_allocations_exam_id_student_id_key UNIQUE (exam_id, student_id);


--
-- Name: seat_allocations seat_allocations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_allocations
    ADD CONSTRAINT seat_allocations_pkey PRIMARY KEY (exam_id, hall_id, seat_row, seat_col);


--
-- Name: semester_plans semester_plans_dept_id_semester_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.semester_plans
    ADD CONSTRAINT semester_plans_dept_id_semester_key UNIQUE (dept_id, semester);


--
-- Name: semester_plans semester_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.semester_plans
    ADD CONSTRAINT semester_plans_pkey PRIMARY KEY (id);


--
-- Name: site_settings site_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_settings
    ADD CONSTRAINT site_settings_pkey PRIMARY KEY (key);


--
-- Name: timetable_slots slots_division_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots
    ADD CONSTRAINT slots_division_uq UNIQUE (division_id, weekday, period);


--
-- Name: timetable_slots slots_professor_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots
    ADD CONSTRAINT slots_professor_uq UNIQUE (professor_id, weekday, period);


--
-- Name: student_details student_details_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_details
    ADD CONSTRAINT student_details_pkey PRIMARY KEY (student_id);


--
-- Name: student_info_requests student_info_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_info_requests
    ADD CONSTRAINT student_info_requests_pkey PRIMARY KEY (id);


--
-- Name: student_profiles student_profiles_enrollment_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_profiles
    ADD CONSTRAINT student_profiles_enrollment_no_key UNIQUE (enrollment_no);


--
-- Name: student_profiles student_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_profiles
    ADD CONSTRAINT student_profiles_pkey PRIMARY KEY (user_id);


--
-- Name: student_semester_history student_semester_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_semester_history
    ADD CONSTRAINT student_semester_history_pkey PRIMARY KEY (student_id, semester);


--
-- Name: subject_division_professors subject_division_professors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subject_division_professors
    ADD CONSTRAINT subject_division_professors_pkey PRIMARY KEY (subject_id, division_id);


--
-- Name: subject_prerequisites subject_prerequisites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subject_prerequisites
    ADD CONSTRAINT subject_prerequisites_pkey PRIMARY KEY (subject_id, requires_id);


--
-- Name: subjects subjects_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_code_key UNIQUE (code);


--
-- Name: subjects subjects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_pkey PRIMARY KEY (id);


--
-- Name: substitutions substitutions_one_place_uq; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_one_place_uq UNIQUE (substitute_professor_id, on_date, period);


--
-- Name: substitutions substitutions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_pkey PRIMARY KEY (id);


--
-- Name: substitutions substitutions_slot_id_on_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_slot_id_on_date_key UNIQUE (slot_id, on_date);


--
-- Name: timetable_permissions timetable_permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_permissions
    ADD CONSTRAINT timetable_permissions_pkey PRIMARY KEY (id);


--
-- Name: timetable_slots timetable_slots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots
    ADD CONSTRAINT timetable_slots_pkey PRIMARY KEY (id);


--
-- Name: transport_passes transport_passes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_passes
    ADD CONSTRAINT transport_passes_pkey PRIMARY KEY (id);


--
-- Name: transport_routes transport_routes_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_routes
    ADD CONSTRAINT transport_routes_name_key UNIQUE (name);


--
-- Name: transport_routes transport_routes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_routes
    ADD CONSTRAINT transport_routes_pkey PRIMARY KEY (id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: absences_prof_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX absences_prof_idx ON public.absences USING btree (professor_id, date_from);


--
-- Name: ai_usage_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ai_usage_user_idx ON public.ai_usage USING btree (user_id, created_at DESC);


--
-- Name: attendance_records_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX attendance_records_student_idx ON public.attendance_records USING btree (student_id);


--
-- Name: attendance_sessions_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX attendance_sessions_uq ON public.attendance_sessions USING btree (subject_id, COALESCE(division_id, 0), session_date, slot);


--
-- Name: audit_action_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_action_idx ON public.audit_log USING btree (action, created_at DESC);


--
-- Name: audit_actor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_actor_idx ON public.audit_log USING btree (actor_id, created_at DESC);


--
-- Name: audit_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_created_idx ON public.audit_log USING btree (created_at DESC);


--
-- Name: book_loans_one_open_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX book_loans_one_open_uq ON public.book_loans USING btree (book_id, user_id) WHERE (returned_on IS NULL);


--
-- Name: book_loans_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX book_loans_open_idx ON public.book_loans USING btree (book_id) WHERE (returned_on IS NULL);


--
-- Name: book_loans_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX book_loans_user_idx ON public.book_loans USING btree (user_id, issued_on DESC);


--
-- Name: books_title_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX books_title_trgm_idx ON public.books USING gin (lower(title) public.gin_trgm_ops);


--
-- Name: cabin_hours_prof_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cabin_hours_prof_idx ON public.cabin_hours USING btree (professor_id);


--
-- Name: division_access_division_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX division_access_division_idx ON public.division_access_requests USING btree (division_id, status);


--
-- Name: division_access_one_pending_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX division_access_one_pending_uq ON public.division_access_requests USING btree (requester_id, division_id) WHERE (status = 'pending'::text);


--
-- Name: division_access_requester_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX division_access_requester_idx ON public.division_access_requests USING btree (requester_id, status);


--
-- Name: divisions_mentor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX divisions_mentor_idx ON public.divisions USING btree (mentor_id);


--
-- Name: exam_duties_prof_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exam_duties_prof_idx ON public.exam_duties USING btree (professor_id);


--
-- Name: exams_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX exams_date_idx ON public.exams USING btree (exam_date);


--
-- Name: exams_one_component_per_subject_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX exams_one_component_per_subject_uq ON public.exams USING btree (subject_id, kind) WHERE (kind = ANY (ARRAY['midterm'::text, 'endsem'::text, 'practical'::text]));


--
-- Name: fee_invoices_due_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fee_invoices_due_idx ON public.fee_invoices USING btree (due_date) WHERE (paid_amount < amount);


--
-- Name: fee_invoices_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fee_invoices_student_idx ON public.fee_invoices USING btree (student_id);


--
-- Name: fee_templates_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fee_templates_uq ON public.fee_templates USING btree (name, COALESCE(dept_id, 0), COALESCE((semester)::integer, 0));


--
-- Name: hostel_alloc_room_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX hostel_alloc_room_idx ON public.hostel_allocations USING btree (room_id) WHERE (status = 'active'::text);


--
-- Name: hostel_one_active_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX hostel_one_active_uq ON public.hostel_allocations USING btree (student_id) WHERE (status = 'active'::text);


--
-- Name: hostel_requests_one_pending_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX hostel_requests_one_pending_uq ON public.hostel_requests USING btree (student_id) WHERE (status = 'pending'::text);


--
-- Name: idempotency_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idempotency_created_idx ON public.idempotency_keys USING btree (created_at);


--
-- Name: lab_assistant_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX lab_assistant_dept_idx ON public.lab_assistant_profiles USING btree (dept_id);


--
-- Name: marks_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX marks_student_idx ON public.marks USING btree (student_id);


--
-- Name: notifications_dedupe_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX notifications_dedupe_uq ON public.notifications USING btree (user_id, dedupe_key) WHERE (dedupe_key IS NOT NULL);


--
-- Name: notifications_unread_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_unread_idx ON public.notifications USING btree (user_id) WHERE (read_at IS NULL);


--
-- Name: notifications_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notifications_user_idx ON public.notifications USING btree (user_id, created_at DESC);


--
-- Name: outbox_queue_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX outbox_queue_idx ON public.outbox USING btree (next_attempt_at) WHERE (status = 'queued'::text);


--
-- Name: parent_links_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX parent_links_student_idx ON public.parent_links USING btree (student_id);


--
-- Name: payment_orders_invoice_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payment_orders_invoice_idx ON public.payment_orders USING btree (invoice_id);


--
-- Name: payment_orders_pid_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX payment_orders_pid_uq ON public.payment_orders USING btree (provider, provider_payment_id) WHERE (provider_payment_id IS NOT NULL);


--
-- Name: payment_orders_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payment_orders_status_idx ON public.payment_orders USING btree (status) WHERE (status = 'needs_refund'::text);


--
-- Name: payments_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payments_created_idx ON public.payments USING btree (created_at DESC);


--
-- Name: payments_invoice_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payments_invoice_idx ON public.payments USING btree (invoice_id);


--
-- Name: payslips_pending_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payslips_pending_idx ON public.payslips USING btree (run_id) WHERE (status = 'pending'::text);


--
-- Name: payslips_prof_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX payslips_prof_idx ON public.payslips USING btree (professor_id);


--
-- Name: placement_app_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX placement_app_student_idx ON public.placement_applications USING btree (student_id);


--
-- Name: professor_profiles_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX professor_profiles_dept_idx ON public.professor_profiles USING btree (dept_id);


--
-- Name: promotions_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX promotions_student_idx ON public.promotions USING btree (student_id, id DESC);


--
-- Name: recovery_codes_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX recovery_codes_user_idx ON public.recovery_codes USING btree (user_id) WHERE (used_at IS NULL);


--
-- Name: registrations_subject_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX registrations_subject_idx ON public.registrations USING btree (subject_id, status, created_at);


--
-- Name: salary_revisions_prof_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX salary_revisions_prof_idx ON public.salary_revisions USING btree (professor_id, created_at DESC);


--
-- Name: sdp_prof_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sdp_prof_idx ON public.subject_division_professors USING btree (professor_id);


--
-- Name: seat_alloc_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX seat_alloc_student_idx ON public.seat_allocations USING btree (student_id);


--
-- Name: slots_room_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX slots_room_uq ON public.timetable_slots USING btree (room_id, weekday, period) WHERE (room_id IS NOT NULL);


--
-- Name: student_info_division_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_info_division_idx ON public.student_info_requests USING btree (division_id, status);


--
-- Name: student_info_one_pending_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX student_info_one_pending_uq ON public.student_info_requests USING btree (requester_id, student_id) WHERE (status = 'pending'::text);


--
-- Name: student_info_student_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_info_student_idx ON public.student_info_requests USING btree (student_id, status);


--
-- Name: student_profiles_cohort_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_profiles_cohort_idx ON public.student_profiles USING btree (dept_id, semester);


--
-- Name: student_profiles_detained_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_profiles_detained_idx ON public.student_profiles USING btree (dept_id, semester) WHERE detained;


--
-- Name: student_profiles_division_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX student_profiles_division_idx ON public.student_profiles USING btree (division_id);


--
-- Name: subjects_cohort_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX subjects_cohort_idx ON public.subjects USING btree (dept_id, semester);


--
-- Name: subjects_group_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX subjects_group_idx ON public.subjects USING btree (group_id) WHERE (group_id IS NOT NULL);


--
-- Name: subjects_prof_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX subjects_prof_idx ON public.subjects USING btree (professor_id);


--
-- Name: substitutions_date_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX substitutions_date_idx ON public.substitutions USING btree (on_date);


--
-- Name: timetable_perm_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX timetable_perm_uq ON public.timetable_permissions USING btree (professor_id, COALESCE(dept_id, 0));


--
-- Name: timetable_slots_subject_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX timetable_slots_subject_idx ON public.timetable_slots USING btree (subject_id);


--
-- Name: transport_one_active_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX transport_one_active_uq ON public.transport_passes USING btree (student_id) WHERE (status = 'active'::text);


--
-- Name: transport_route_active_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX transport_route_active_idx ON public.transport_passes USING btree (route_id) WHERE (status = 'active'::text);


--
-- Name: users_email_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_uq ON public.users USING btree (lower(email)) WHERE (email IS NOT NULL);


--
-- Name: users_login_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_login_id_uq ON public.users USING btree (lower(login_id));


--
-- Name: users_login_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_login_trgm_idx ON public.users USING gin (lower(login_id) public.gin_trgm_ops);


--
-- Name: users_name_trgm_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_name_trgm_idx ON public.users USING gin (lower(full_name) public.gin_trgm_ops);


--
-- Name: users_role_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX users_role_status_idx ON public.users USING btree (role, status);


--
-- Name: audit_log audit_log_guard_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_log_guard_trg BEFORE DELETE OR UPDATE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public.audit_log_guard();


--
-- Name: marks marks_max_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER marks_max_trg BEFORE INSERT OR UPDATE ON public.marks FOR EACH ROW EXECUTE FUNCTION public.enforce_marks_max();


--
-- Name: absences absences_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absences
    ADD CONSTRAINT absences_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: absences absences_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.absences
    ADD CONSTRAINT absences_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: academic_terms academic_terms_started_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.academic_terms
    ADD CONSTRAINT academic_terms_started_by_fkey FOREIGN KEY (started_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: ai_usage ai_usage_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_usage
    ADD CONSTRAINT ai_usage_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: attendance_records attendance_records_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.attendance_sessions(id) ON DELETE CASCADE;


--
-- Name: attendance_records attendance_records_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: attendance_sessions attendance_sessions_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_division_id_fkey FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE CASCADE;


--
-- Name: attendance_sessions attendance_sessions_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id);


--
-- Name: attendance_sessions attendance_sessions_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE;


--
-- Name: audit_log audit_log_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: book_loans book_loans_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_loans
    ADD CONSTRAINT book_loans_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE CASCADE;


--
-- Name: book_loans book_loans_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_loans
    ADD CONSTRAINT book_loans_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.fee_invoices(id) ON DELETE SET NULL;


--
-- Name: book_loans book_loans_issued_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_loans
    ADD CONSTRAINT book_loans_issued_by_fkey FOREIGN KEY (issued_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: book_loans book_loans_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.book_loans
    ADD CONSTRAINT book_loans_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: cabin_hours cabin_hours_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cabin_hours
    ADD CONSTRAINT cabin_hours_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: division_access_requests division_access_requests_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.division_access_requests
    ADD CONSTRAINT division_access_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: division_access_requests division_access_requests_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.division_access_requests
    ADD CONSTRAINT division_access_requests_division_id_fkey FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE CASCADE;


--
-- Name: division_access_requests division_access_requests_requester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.division_access_requests
    ADD CONSTRAINT division_access_requests_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: divisions divisions_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions
    ADD CONSTRAINT divisions_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id) ON DELETE CASCADE;


--
-- Name: divisions divisions_mentor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.divisions
    ADD CONSTRAINT divisions_mentor_id_fkey FOREIGN KEY (mentor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: elective_groups elective_groups_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.elective_groups
    ADD CONSTRAINT elective_groups_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id) ON DELETE CASCADE;


--
-- Name: enrollment_counters enrollment_counters_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollment_counters
    ADD CONSTRAINT enrollment_counters_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id) ON DELETE CASCADE;


--
-- Name: exam_duties exam_duties_exam_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_duties
    ADD CONSTRAINT exam_duties_exam_id_fkey FOREIGN KEY (exam_id) REFERENCES public.exams(id) ON DELETE CASCADE;


--
-- Name: exam_duties exam_duties_hall_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_duties
    ADD CONSTRAINT exam_duties_hall_id_fkey FOREIGN KEY (hall_id) REFERENCES public.exam_halls(id) ON DELETE CASCADE;


--
-- Name: exam_duties exam_duties_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exam_duties
    ADD CONSTRAINT exam_duties_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: exams exams_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exams
    ADD CONSTRAINT exams_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE;


--
-- Name: fee_invoices fee_invoices_structure_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_invoices
    ADD CONSTRAINT fee_invoices_structure_id_fkey FOREIGN KEY (structure_id) REFERENCES public.fee_structures(id) ON DELETE CASCADE;


--
-- Name: fee_invoices fee_invoices_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_invoices
    ADD CONSTRAINT fee_invoices_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: fee_structures fee_structures_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_structures
    ADD CONSTRAINT fee_structures_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: fee_structures fee_structures_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_structures
    ADD CONSTRAINT fee_structures_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id);


--
-- Name: fee_structures fee_structures_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_structures
    ADD CONSTRAINT fee_structures_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.fee_templates(id) ON DELETE SET NULL;


--
-- Name: fee_structures fee_structures_term_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_structures
    ADD CONSTRAINT fee_structures_term_id_fkey FOREIGN KEY (term_id) REFERENCES public.academic_terms(id) ON DELETE SET NULL;


--
-- Name: fee_templates fee_templates_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_templates
    ADD CONSTRAINT fee_templates_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: fee_templates fee_templates_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fee_templates
    ADD CONSTRAINT fee_templates_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id) ON DELETE CASCADE;


--
-- Name: hostel_allocations hostel_allocations_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_allocations
    ADD CONSTRAINT hostel_allocations_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.fee_invoices(id) ON DELETE SET NULL;


--
-- Name: hostel_allocations hostel_allocations_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_allocations
    ADD CONSTRAINT hostel_allocations_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.hostel_rooms(id) ON DELETE CASCADE;


--
-- Name: hostel_allocations hostel_allocations_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_allocations
    ADD CONSTRAINT hostel_allocations_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: hostel_requests hostel_requests_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_requests
    ADD CONSTRAINT hostel_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: hostel_requests hostel_requests_hostel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_requests
    ADD CONSTRAINT hostel_requests_hostel_id_fkey FOREIGN KEY (hostel_id) REFERENCES public.hostels(id) ON DELETE SET NULL;


--
-- Name: hostel_requests hostel_requests_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_requests
    ADD CONSTRAINT hostel_requests_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: hostel_rooms hostel_rooms_hostel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hostel_rooms
    ADD CONSTRAINT hostel_rooms_hostel_id_fkey FOREIGN KEY (hostel_id) REFERENCES public.hostels(id) ON DELETE CASCADE;


--
-- Name: idempotency_keys idempotency_keys_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: increment_cycles increment_cycles_applied_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.increment_cycles
    ADD CONSTRAINT increment_cycles_applied_by_fkey FOREIGN KEY (applied_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: increment_log increment_log_cycle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.increment_log
    ADD CONSTRAINT increment_log_cycle_id_fkey FOREIGN KEY (cycle_id) REFERENCES public.increment_cycles(id) ON DELETE CASCADE;


--
-- Name: increment_log increment_log_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.increment_log
    ADD CONSTRAINT increment_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: lab_assistant_profiles lab_assistant_profiles_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_assistant_profiles
    ADD CONSTRAINT lab_assistant_profiles_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id);


--
-- Name: lab_assistant_profiles lab_assistant_profiles_rank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_assistant_profiles
    ADD CONSTRAINT lab_assistant_profiles_rank_id_fkey FOREIGN KEY (rank_id) REFERENCES public.faculty_ranks(id) ON DELETE SET NULL;


--
-- Name: lab_assistant_profiles lab_assistant_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_assistant_profiles
    ADD CONSTRAINT lab_assistant_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: marks marks_entered_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marks
    ADD CONSTRAINT marks_entered_by_fkey FOREIGN KEY (entered_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: marks marks_exam_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marks
    ADD CONSTRAINT marks_exam_id_fkey FOREIGN KEY (exam_id) REFERENCES public.exams(id) ON DELETE CASCADE;


--
-- Name: marks marks_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marks
    ADD CONSTRAINT marks_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: module_access module_access_granted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_access
    ADD CONSTRAINT module_access_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: module_access module_access_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.module_access
    ADD CONSTRAINT module_access_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: notification_prefs notification_prefs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_prefs
    ADD CONSTRAINT notification_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: outbox outbox_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outbox
    ADD CONSTRAINT outbox_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: parent_links parent_links_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_links
    ADD CONSTRAINT parent_links_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: parent_links parent_links_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.parent_links
    ADD CONSTRAINT parent_links_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payment_orders payment_orders_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders
    ADD CONSTRAINT payment_orders_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.fee_invoices(id) ON DELETE CASCADE;


--
-- Name: payment_orders payment_orders_payer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders
    ADD CONSTRAINT payment_orders_payer_id_fkey FOREIGN KEY (payer_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: payment_orders payment_orders_payment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders
    ADD CONSTRAINT payment_orders_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id) ON DELETE SET NULL;


--
-- Name: payment_orders payment_orders_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_orders
    ADD CONSTRAINT payment_orders_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: payments payments_collected_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_collected_by_fkey FOREIGN KEY (collected_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: payments payments_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.fee_invoices(id) ON DELETE CASCADE;


--
-- Name: payments payments_verified_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: payroll_runs payroll_runs_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payroll_runs
    ADD CONSTRAINT payroll_runs_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: payslips payslips_paid_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payslips
    ADD CONSTRAINT payslips_paid_by_fkey FOREIGN KEY (paid_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: payslips payslips_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payslips
    ADD CONSTRAINT payslips_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id);


--
-- Name: payslips payslips_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payslips
    ADD CONSTRAINT payslips_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.payroll_runs(id) ON DELETE CASCADE;


--
-- Name: payslips payslips_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payslips
    ADD CONSTRAINT payslips_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: placement_applications placement_applications_drive_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_applications
    ADD CONSTRAINT placement_applications_drive_id_fkey FOREIGN KEY (drive_id) REFERENCES public.placement_drives(id) ON DELETE CASCADE;


--
-- Name: placement_applications placement_applications_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_applications
    ADD CONSTRAINT placement_applications_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: placement_applications placement_applications_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_applications
    ADD CONSTRAINT placement_applications_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: placement_drives placement_drives_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_drives
    ADD CONSTRAINT placement_drives_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: placement_drives placement_drives_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.placement_drives
    ADD CONSTRAINT placement_drives_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: professor_availability professor_availability_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professor_availability
    ADD CONSTRAINT professor_availability_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: professor_profiles professor_profiles_cabin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professor_profiles
    ADD CONSTRAINT professor_profiles_cabin_id_fkey FOREIGN KEY (cabin_id) REFERENCES public.cabins(id) ON DELETE SET NULL;


--
-- Name: professor_profiles professor_profiles_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professor_profiles
    ADD CONSTRAINT professor_profiles_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id);


--
-- Name: professor_profiles professor_profiles_rank_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professor_profiles
    ADD CONSTRAINT professor_profiles_rank_id_fkey FOREIGN KEY (rank_id) REFERENCES public.faculty_ranks(id) ON DELETE SET NULL;


--
-- Name: professor_profiles professor_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professor_profiles
    ADD CONSTRAINT professor_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: programs programs_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.programs
    ADD CONSTRAINT programs_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id) ON DELETE CASCADE;


--
-- Name: promotions promotions_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotions
    ADD CONSTRAINT promotions_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: promotions promotions_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotions
    ADD CONSTRAINT promotions_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: recovery_codes recovery_codes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recovery_codes
    ADD CONSTRAINT recovery_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: registration_windows registration_windows_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_windows
    ADD CONSTRAINT registration_windows_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: registration_windows registration_windows_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registration_windows
    ADD CONSTRAINT registration_windows_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id) ON DELETE CASCADE;


--
-- Name: registrations registrations_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registrations
    ADD CONSTRAINT registrations_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: registrations registrations_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registrations
    ADD CONSTRAINT registrations_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE;


--
-- Name: registrations registrations_window_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.registrations
    ADD CONSTRAINT registrations_window_id_fkey FOREIGN KEY (window_id) REFERENCES public.registration_windows(id) ON DELETE SET NULL;


--
-- Name: route_stops route_stops_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_stops
    ADD CONSTRAINT route_stops_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.transport_routes(id) ON DELETE CASCADE;


--
-- Name: salary_revisions salary_revisions_changed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_revisions
    ADD CONSTRAINT salary_revisions_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: salary_revisions salary_revisions_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_revisions
    ADD CONSTRAINT salary_revisions_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: salary_structures salary_structures_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_structures
    ADD CONSTRAINT salary_structures_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: salary_structures salary_structures_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.salary_structures
    ADD CONSTRAINT salary_structures_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: seat_allocations seat_allocations_exam_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_allocations
    ADD CONSTRAINT seat_allocations_exam_id_fkey FOREIGN KEY (exam_id) REFERENCES public.exams(id) ON DELETE CASCADE;


--
-- Name: seat_allocations seat_allocations_hall_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_allocations
    ADD CONSTRAINT seat_allocations_hall_id_fkey FOREIGN KEY (hall_id) REFERENCES public.exam_halls(id) ON DELETE CASCADE;


--
-- Name: seat_allocations seat_allocations_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_allocations
    ADD CONSTRAINT seat_allocations_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: semester_plans semester_plans_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.semester_plans
    ADD CONSTRAINT semester_plans_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id) ON DELETE CASCADE;


--
-- Name: site_settings site_settings_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.site_settings
    ADD CONSTRAINT site_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: student_details student_details_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_details
    ADD CONSTRAINT student_details_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: student_info_requests student_info_requests_decided_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_info_requests
    ADD CONSTRAINT student_info_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: student_info_requests student_info_requests_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_info_requests
    ADD CONSTRAINT student_info_requests_division_id_fkey FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE SET NULL;


--
-- Name: student_info_requests student_info_requests_requester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_info_requests
    ADD CONSTRAINT student_info_requests_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: student_info_requests student_info_requests_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_info_requests
    ADD CONSTRAINT student_info_requests_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: student_profiles student_profiles_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_profiles
    ADD CONSTRAINT student_profiles_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id);


--
-- Name: student_profiles student_profiles_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_profiles
    ADD CONSTRAINT student_profiles_division_id_fkey FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE SET NULL;


--
-- Name: student_profiles student_profiles_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_profiles
    ADD CONSTRAINT student_profiles_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.programs(id) ON DELETE SET NULL;


--
-- Name: student_profiles student_profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_profiles
    ADD CONSTRAINT student_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: student_semester_history student_semester_history_mentor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_semester_history
    ADD CONSTRAINT student_semester_history_mentor_id_fkey FOREIGN KEY (mentor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: student_semester_history student_semester_history_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.student_semester_history
    ADD CONSTRAINT student_semester_history_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: subject_division_professors subject_division_professors_assigned_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subject_division_professors
    ADD CONSTRAINT subject_division_professors_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: subject_division_professors subject_division_professors_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subject_division_professors
    ADD CONSTRAINT subject_division_professors_division_id_fkey FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE CASCADE;


--
-- Name: subject_division_professors subject_division_professors_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subject_division_professors
    ADD CONSTRAINT subject_division_professors_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: subject_division_professors subject_division_professors_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subject_division_professors
    ADD CONSTRAINT subject_division_professors_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE;


--
-- Name: subject_prerequisites subject_prerequisites_requires_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subject_prerequisites
    ADD CONSTRAINT subject_prerequisites_requires_id_fkey FOREIGN KEY (requires_id) REFERENCES public.subjects(id) ON DELETE CASCADE;


--
-- Name: subject_prerequisites subject_prerequisites_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subject_prerequisites
    ADD CONSTRAINT subject_prerequisites_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE;


--
-- Name: subjects subjects_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id);


--
-- Name: subjects subjects_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.elective_groups(id) ON DELETE SET NULL;


--
-- Name: subjects subjects_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: subjects subjects_taught_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subjects
    ADD CONSTRAINT subjects_taught_by_fkey FOREIGN KEY (taught_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: substitutions substitutions_absence_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_absence_id_fkey FOREIGN KEY (absence_id) REFERENCES public.absences(id) ON DELETE SET NULL;


--
-- Name: substitutions substitutions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: substitutions substitutions_original_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_original_professor_id_fkey FOREIGN KEY (original_professor_id) REFERENCES public.users(id);


--
-- Name: substitutions substitutions_slot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_slot_id_fkey FOREIGN KEY (slot_id) REFERENCES public.timetable_slots(id) ON DELETE CASCADE;


--
-- Name: substitutions substitutions_substitute_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.substitutions
    ADD CONSTRAINT substitutions_substitute_professor_id_fkey FOREIGN KEY (substitute_professor_id) REFERENCES public.users(id);


--
-- Name: timetable_permissions timetable_permissions_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_permissions
    ADD CONSTRAINT timetable_permissions_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.departments(id) ON DELETE CASCADE;


--
-- Name: timetable_permissions timetable_permissions_granted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_permissions
    ADD CONSTRAINT timetable_permissions_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: timetable_permissions timetable_permissions_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_permissions
    ADD CONSTRAINT timetable_permissions_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: timetable_slots timetable_slots_division_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots
    ADD CONSTRAINT timetable_slots_division_id_fkey FOREIGN KEY (division_id) REFERENCES public.divisions(id) ON DELETE CASCADE;


--
-- Name: timetable_slots timetable_slots_professor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots
    ADD CONSTRAINT timetable_slots_professor_id_fkey FOREIGN KEY (professor_id) REFERENCES public.users(id);


--
-- Name: timetable_slots timetable_slots_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots
    ADD CONSTRAINT timetable_slots_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE SET NULL;


--
-- Name: timetable_slots timetable_slots_subject_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots
    ADD CONSTRAINT timetable_slots_subject_id_fkey FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE;


--
-- Name: timetable_slots timetable_slots_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.timetable_slots
    ADD CONSTRAINT timetable_slots_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: transport_passes transport_passes_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_passes
    ADD CONSTRAINT transport_passes_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.fee_invoices(id) ON DELETE SET NULL;


--
-- Name: transport_passes transport_passes_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_passes
    ADD CONSTRAINT transport_passes_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.transport_routes(id) ON DELETE CASCADE;


--
-- Name: transport_passes transport_passes_stop_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_passes
    ADD CONSTRAINT transport_passes_stop_id_fkey FOREIGN KEY (stop_id) REFERENCES public.route_stops(id) ON DELETE CASCADE;


--
-- Name: transport_passes transport_passes_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transport_passes
    ADD CONSTRAINT transport_passes_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: users users_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: users users_verified_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- PostgreSQL database dump complete
--

\unrestrict HTs8rTPshrOfo3Z3g2kW4D3t5hXy2oTg6Ff0dCxgqhRiBvOMLLvhJj6bSG527rT
