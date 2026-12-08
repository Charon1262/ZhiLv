-- =====================================================================
-- 知旅 · 数据库结构快照（PostgreSQL 16）
--
-- ⚠ 本文件由 pg_dump 生成，仅供查阅，不要用它变更数据库。
--    可执行入口是迁移：scripts/sql/migrations/ + apps/server/scripts/migrate.mjs
--    建库 / 升级：cd apps\server && npm run db:migrate
--
-- 结构变更请新增 000X_xxx.sql，然后重新生成本文件，保证快照与迁移结果一致。
-- 生成时间：2026-11-30 16:29
-- =====================================================================
\restrict iCgqYiYnrdOfbGe7tfvXqxXih5S4nwDgiBGOJaC7uHRtaBuvP2cXdivvUeHxRdw
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
COMMENT ON EXTENSION pg_trgm IS 'text similarity measurement and index searching based on trigrams';
CREATE TABLE public.admin_permission (
    id bigint NOT NULL,
    code character varying(64) NOT NULL,
    name character varying(64) NOT NULL,
    module character varying(32) NOT NULL
);
ALTER TABLE public.admin_permission ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.admin_permission_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.admin_role (
    id bigint NOT NULL,
    code character varying(32) NOT NULL,
    name character varying(64) NOT NULL,
    description character varying(255),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.admin_role ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.admin_role_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.admin_user (
    id bigint NOT NULL,
    username character varying(64) NOT NULL,
    password_hash character varying(255) NOT NULL,
    display_name character varying(64) NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_admin_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying])::text[])))
);
ALTER TABLE public.admin_user ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.admin_user_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.admin_user_role (
    id bigint NOT NULL,
    admin_user_id bigint NOT NULL,
    role_id bigint NOT NULL
);
ALTER TABLE public.admin_user_role ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.admin_user_role_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.analytics_event (
    id bigint NOT NULL,
    event_name character varying(64) NOT NULL,
    user_id bigint,
    trip_id bigint,
    props jsonb DEFAULT '{}'::jsonb NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.analytics_event ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.analytics_event_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.app_user (
    id bigint NOT NULL,
    phone_cipher text,
    phone_hash character(64),
    wechat_openid character varying(64),
    nickname character varying(64),
    avatar_url text,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    agreement_version character varying(32),
    agreement_accepted_at timestamp with time zone,
    last_login_at timestamp with time zone,
    deletion_requested_at timestamp with time zone,
    deletion_due_at timestamp with time zone,
    anonymized_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_app_user_phone CHECK (((anonymized_at IS NOT NULL) OR ((phone_cipher IS NOT NULL) AND (phone_hash IS NOT NULL)))),
    CONSTRAINT ck_app_user_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying, 'deactivated'::character varying])::text[])))
);
COMMENT ON TABLE public.app_user IS '游客账号主体；注销 7 天冷静期后匿名化，行保留以支撑协作行程展示';
ALTER TABLE public.app_user ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.app_user_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.audit_log (
    id bigint NOT NULL,
    actor_id bigint,
    actor_type character varying(16) NOT NULL,
    action character varying(64) NOT NULL,
    target_type character varying(32),
    target_id bigint,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    result character varying(16) DEFAULT 'success'::character varying NOT NULL,
    ip character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_audit_actor CHECK (((actor_type)::text = ANY ((ARRAY['admin'::character varying, 'user'::character varying, 'system'::character varying])::text[]))),
    CONSTRAINT ck_audit_result CHECK (((result)::text = ANY ((ARRAY['success'::character varying, 'fail'::character varying])::text[])))
);
ALTER TABLE public.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.chat_session (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    trip_id bigint,
    messages jsonb DEFAULT '[]'::jsonb NOT NULL,
    parsed_condition jsonb DEFAULT '{}'::jsonb NOT NULL,
    turn_count smallint DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_chat_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'confirmed'::character varying, 'abandoned'::character varying])::text[])))
);
ALTER TABLE public.chat_session ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.chat_session_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.content_issue (
    id bigint NOT NULL,
    poi_id bigint NOT NULL,
    issue_type character varying(32) NOT NULL,
    detail character varying(255),
    status character varying(16) DEFAULT 'open'::character varying NOT NULL,
    detected_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_by bigint,
    resolved_at timestamp with time zone,
    CONSTRAINT ck_issue_status CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'resolved'::character varying, 'ignored'::character varying])::text[]))),
    CONSTRAINT ck_issue_type CHECK (((issue_type)::text = ANY ((ARRAY['missing_field'::character varying, 'duplicate'::character varying, 'link_broken'::character varying, 'rating_abnormal'::character varying, 'unverified'::character varying])::text[])))
);
ALTER TABLE public.content_issue ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.content_issue_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.destination (
    id bigint NOT NULL,
    city_code character varying(16) NOT NULL,
    name character varying(64) NOT NULL,
    province character varying(32),
    status character varying(16) DEFAULT 'open'::character varying NOT NULL,
    is_hot boolean DEFAULT false NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    center_lat numeric(9,6),
    center_lng numeric(9,6),
    intro text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    cover_url text,
    CONSTRAINT ck_destination_status CHECK (((status)::text = ANY ((ARRAY['open'::character varying, 'closed'::character varying])::text[])))
);
ALTER TABLE public.destination ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.destination_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.external_link (
    id bigint NOT NULL,
    poi_id bigint NOT NULL,
    platform character varying(32) NOT NULL,
    url text NOT NULL,
    link_type character varying(16) DEFAULT 'info'::character varying NOT NULL,
    status character varying(16) DEFAULT 'unknown'::character varying NOT NULL,
    last_checked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_link_status CHECK (((status)::text = ANY ((ARRAY['valid'::character varying, 'invalid'::character varying, 'unknown'::character varying])::text[]))),
    CONSTRAINT ck_link_type CHECK (((link_type)::text = ANY ((ARRAY['booking'::character varying, 'ticket'::character varying, 'info'::character varying])::text[])))
);
ALTER TABLE public.external_link ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.external_link_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.favorite (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    target_type character varying(16) NOT NULL,
    target_id bigint NOT NULL,
    note character varying(255),
    category character varying(32),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_favorite_target CHECK (((target_type)::text = ANY ((ARRAY['poi'::character varying, 'trip'::character varying])::text[])))
);
ALTER TABLE public.favorite ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.favorite_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.guide_import (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    trip_id bigint,
    source_type character varying(16) NOT NULL,
    char_count integer DEFAULT 0 NOT NULL,
    extracted jsonb DEFAULT '[]'::jsonb NOT NULL,
    city_guess jsonb DEFAULT '[]'::jsonb NOT NULL,
    day_count_guess smallint,
    accepted_count smallint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_guide_source CHECK (((source_type)::text = ANY ((ARRAY['text'::character varying, 'link'::character varying])::text[])))
);
COMMENT ON TABLE public.guide_import IS '不落原文（BR-16）；extracted 仅存解析出的点位与出处片段';
ALTER TABLE public.guide_import ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.guide_import_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.metric_definition (
    id bigint NOT NULL,
    metric_code character varying(64) NOT NULL,
    name character varying(128) NOT NULL,
    formula_text text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.metric_definition ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.metric_definition_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.poi (
    id bigint NOT NULL,
    destination_id bigint NOT NULL,
    poi_type character varying(16) NOT NULL,
    name character varying(128) NOT NULL,
    address character varying(255),
    lat numeric(9,6),
    lng numeric(9,6),
    open_hours character varying(128),
    suggested_minutes smallint,
    avg_cost numeric(10,2),
    cover_url text,
    images jsonb DEFAULT '[]'::jsonb NOT NULL,
    extra jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(16) DEFAULT 'visible'::character varying NOT NULL,
    source character varying(16) DEFAULT 'vendor'::character varying NOT NULL,
    vendor_ref character varying(64),
    completeness_score smallint DEFAULT 0 NOT NULL,
    last_synced_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    intro text,
    intro_draft text,
    intro_status character varying(16) DEFAULT 'none'::character varying NOT NULL,
    intro_generated_at timestamp with time zone,
    intro_reviewed_by bigint,
    intro_reviewed_at timestamp with time zone,
    CONSTRAINT ck_poi_intro_draft CHECK (((intro_status)::text <> 'pending'::text) OR (intro_draft IS NOT NULL)),
    CONSTRAINT ck_poi_intro_status CHECK (((intro_status)::text = ANY ((ARRAY['none'::character varying, 'pending'::character varying, 'rejected'::character varying])::text[]))),
    CONSTRAINT ck_poi_score CHECK (((completeness_score >= 0) AND (completeness_score <= 100))),
    CONSTRAINT ck_poi_source CHECK (((source)::text = ANY ((ARRAY['vendor'::character varying, 'manual'::character varying, 'import'::character varying])::text[]))),
    CONSTRAINT ck_poi_status CHECK (((status)::text = ANY ((ARRAY['visible'::character varying, 'offline'::character varying])::text[]))),
    CONSTRAINT ck_poi_type CHECK (((poi_type)::text = ANY ((ARRAY['sight'::character varying, 'food'::character varying, 'stay'::character varying])::text[])))
);
COMMENT ON TABLE public.poi IS '景点/餐饮/住宿统一表；下架用 status，不物理删除（BR-06）';
CREATE TABLE public.poi_field_source (
    id bigint NOT NULL,
    poi_id bigint NOT NULL,
    field_name character varying(64) NOT NULL,
    source_value text,
    manual_value text,
    calibrated_by bigint,
    calibrated_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public.poi_field_source IS '有 manual_value 即视为已人工校准，同步不得覆盖（BR-05）';
ALTER TABLE public.poi_field_source ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.poi_field_source_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
ALTER TABLE public.poi ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.poi_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.poi_tag (
    id bigint NOT NULL,
    poi_id bigint NOT NULL,
    tag_id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.poi_tag ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.poi_tag_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.reason_rule (
    id bigint NOT NULL,
    combo jsonb NOT NULL,
    reason_text character varying(64) NOT NULL,
    priority integer DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_reason_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying])::text[])))
);
ALTER TABLE public.reason_rule ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.reason_rule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.role_permission (
    id bigint NOT NULL,
    role_id bigint NOT NULL,
    permission_id bigint NOT NULL
);
ALTER TABLE public.role_permission ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.role_permission_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.schema_migrations (
    version character varying(16) NOT NULL,
    name character varying(128) NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public.sync_batch (
    id bigint NOT NULL,
    vendor character varying(32) NOT NULL,
    started_at timestamp with time zone NOT NULL,
    finished_at timestamp with time zone,
    total_count integer DEFAULT 0 NOT NULL,
    updated_count integer DEFAULT 0 NOT NULL,
    skipped_count integer DEFAULT 0 NOT NULL,
    failed_count integer DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'running'::character varying NOT NULL,
    CONSTRAINT ck_sync_status CHECK (((status)::text = ANY ((ARRAY['running'::character varying, 'success'::character varying, 'partial'::character varying, 'failed'::character varying])::text[])))
);
ALTER TABLE public.sync_batch ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.sync_batch_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.tag (
    id bigint NOT NULL,
    domain character varying(16) NOT NULL,
    name character varying(32) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_tag_domain CHECK (((domain)::text = ANY ((ARRAY['crowd'::character varying, 'interest'::character varying, 'pace'::character varying, 'budget'::character varying])::text[]))),
    CONSTRAINT ck_tag_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying])::text[])))
);
ALTER TABLE public.tag ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.tag_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.tip (
    id bigint NOT NULL,
    title character varying(128) NOT NULL,
    content text NOT NULL,
    image_url text,
    status character varying(16) DEFAULT 'online'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_tip_status CHECK (((status)::text = ANY ((ARRAY['online'::character varying, 'offline'::character varying])::text[])))
);
CREATE TABLE public.tip_dismissal (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    trip_id bigint NOT NULL,
    tip_id bigint NOT NULL,
    dismissed_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.tip_dismissal ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.tip_dismissal_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
ALTER TABLE public.tip ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.tip_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.tip_target (
    id bigint NOT NULL,
    tip_id bigint NOT NULL,
    target_type character varying(16) NOT NULL,
    target_id bigint NOT NULL,
    CONSTRAINT ck_tip_target_type CHECK (((target_type)::text = ANY ((ARRAY['destination'::character varying, 'poi'::character varying, 'tag'::character varying])::text[])))
);
ALTER TABLE public.tip_target ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.tip_target_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.tip_trigger (
    id bigint NOT NULL,
    tip_id bigint NOT NULL,
    crowd_tag_id bigint,
    time_slot character varying(16) DEFAULT 'any'::character varying NOT NULL,
    poi_type character varying(16),
    priority integer DEFAULT 0 NOT NULL,
    CONSTRAINT ck_trigger_poi_type CHECK (((poi_type IS NULL) OR ((poi_type)::text = ANY ((ARRAY['sight'::character varying, 'food'::character varying, 'stay'::character varying])::text[])))),
    CONSTRAINT ck_trigger_slot CHECK (((time_slot)::text = ANY ((ARRAY['any'::character varying, 'morning'::character varying, 'afternoon'::character varying, 'evening'::character varying])::text[])))
);
ALTER TABLE public.tip_trigger ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.tip_trigger_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.trip (
    id bigint NOT NULL,
    owner_id bigint NOT NULL,
    title character varying(128) NOT NULL,
    status character varying(16) DEFAULT 'draft'::character varying NOT NULL,
    input_source character varying(16) DEFAULT 'form'::character varying NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    day_count smallint NOT NULL,
    city_count smallint DEFAULT 1 NOT NULL,
    travelers jsonb DEFAULT '{}'::jsonb NOT NULL,
    budget_amount numeric(10,2) NOT NULL,
    budget_is_estimated boolean DEFAULT false NOT NULL,
    condition_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    constraint_report jsonb DEFAULT '{}'::jsonb NOT NULL,
    saved_at timestamp with time zone,
    archived_at timestamp with time zone,
    deleted_at timestamp with time zone,
    purge_after timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_trip_budget CHECK ((budget_amount >= (0)::numeric)),
    CONSTRAINT ck_trip_date CHECK ((end_date >= start_date)),
    CONSTRAINT ck_trip_input_source CHECK (((input_source)::text = ANY ((ARRAY['form'::character varying, 'chat'::character varying, 'import'::character varying])::text[]))),
    CONSTRAINT ck_trip_status CHECK (((status)::text = ANY ((ARRAY['draft'::character varying, 'confirmed'::character varying, 'archived'::character varying, 'deleted'::character varying])::text[])))
);
COMMENT ON TABLE public.trip IS '一次出行的方案；condition_snapshot 存条件对象，constraint_report 存约束满足报告';
CREATE TABLE public.trip_change_log (
    id bigint NOT NULL,
    trip_id bigint NOT NULL,
    actor_id bigint NOT NULL,
    actor_role character varying(16) NOT NULL,
    change_type character varying(32) NOT NULL,
    target_node_id bigint,
    source character varying(16) DEFAULT 'manual'::character varying NOT NULL,
    before_data jsonb,
    after_data jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_change_source CHECK (((source)::text = ANY ((ARRAY['manual'::character varying, 'assistant'::character varying])::text[]))),
    CONSTRAINT ck_change_type CHECK (((change_type)::text = ANY ((ARRAY['node_add'::character varying, 'node_remove'::character varying, 'node_replace'::character varying, 'node_move'::character varying, 'node_time'::character varying, 'condition_change'::character varying, 'member_change'::character varying, 'owner_transfer'::character varying, 'archive'::character varying, 'ai_proposal'::character varying, 'budget_adjust'::character varying])::text[])))
);
ALTER TABLE public.trip_change_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_change_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.trip_checklist_item (
    id bigint NOT NULL,
    trip_id bigint NOT NULL,
    category character varying(16) NOT NULL,
    title character varying(128) NOT NULL,
    note text,
    sort_order integer DEFAULT 0 NOT NULL,
    checked_by bigint,
    checked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_checklist_category CHECK (((category)::text = ANY ((ARRAY['doc'::character varying, 'booking'::character varying, 'transport'::character varying, 'clothing'::character varying, 'gear'::character varying, 'other'::character varying])::text[])))
);
ALTER TABLE public.trip_checklist_item ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_checklist_item_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.trip_city_segment (
    id bigint NOT NULL,
    trip_id bigint NOT NULL,
    city_code character varying(16) NOT NULL,
    city_name character varying(64) NOT NULL,
    seq smallint NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_segment_date CHECK ((end_date >= start_date))
);
ALTER TABLE public.trip_city_segment ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_city_segment_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.trip_day (
    id bigint NOT NULL,
    trip_id bigint NOT NULL,
    day_index smallint NOT NULL,
    trip_date date NOT NULL,
    city_segment_id bigint NOT NULL,
    city_label character varying(64) NOT NULL,
    day_cost numeric(10,2) DEFAULT 0 NOT NULL,
    note character varying(255),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_trip_day_index CHECK ((day_index >= 1))
);
ALTER TABLE public.trip_day ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_day_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
ALTER TABLE public.trip ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.trip_invitation (
    id bigint NOT NULL,
    trip_id bigint NOT NULL,
    code character varying(16) NOT NULL,
    created_by bigint NOT NULL,
    max_members smallint DEFAULT 6 NOT NULL,
    used_count smallint DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_invitation_status CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'expired'::character varying, 'revoked'::character varying])::text[])))
);
ALTER TABLE public.trip_invitation ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_invitation_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.trip_member (
    id bigint NOT NULL,
    trip_id bigint NOT NULL,
    user_id bigint NOT NULL,
    role character varying(16) DEFAULT 'member'::character varying NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL,
    removed_at timestamp with time zone,
    CONSTRAINT ck_member_role CHECK (((role)::text = ANY ((ARRAY['owner'::character varying, 'member'::character varying])::text[])))
);
ALTER TABLE public.trip_member ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_member_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.trip_node (
    id bigint NOT NULL,
    trip_id bigint NOT NULL,
    trip_day_id bigint NOT NULL,
    seq smallint NOT NULL,
    node_type character varying(16) NOT NULL,
    poi_id bigint,
    name character varying(128) NOT NULL,
    start_time time without time zone,
    end_time time without time zone,
    duration_minutes smallint,
    cost_amount numeric(10,2) DEFAULT 0 NOT NULL,
    transport_cost numeric(10,2) DEFAULT 0 NOT NULL,
    transport_mode character varying(16),
    transport_minutes smallint,
    time_confidence character varying(16) DEFAULT 'estimate'::character varying NOT NULL,
    reason_text character varying(255),
    source_type character varying(16) DEFAULT 'system'::character varying NOT NULL,
    is_pending_info boolean DEFAULT false NOT NULL,
    remark character varying(255),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_node_confidence CHECK (((time_confidence)::text = ANY ((ARRAY['verified'::character varying, 'estimate'::character varying])::text[]))),
    CONSTRAINT ck_node_cost CHECK ((cost_amount >= (0)::numeric)),
    CONSTRAINT ck_node_transport_cost CHECK ((transport_cost >= (0)::numeric)),
    CONSTRAINT ck_node_source CHECK (((source_type)::text = ANY ((ARRAY['system'::character varying, 'guide'::character varying, 'manual'::character varying, 'favorite'::character varying])::text[]))),
    CONSTRAINT ck_node_type CHECK (((node_type)::text = ANY ((ARRAY['sight'::character varying, 'food'::character varying, 'stay'::character varying, 'transport'::character varying])::text[])))
);
COMMENT ON TABLE public.trip_node IS '时间轴节点；is_pending_info 用于攻略导入的“待补全”占位';
ALTER TABLE public.trip_node ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_node_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.trip_proposal (
    id bigint NOT NULL,
    trip_id bigint NOT NULL,
    initiator_id bigint NOT NULL,
    instruction_text character varying(500) NOT NULL,
    changes jsonb DEFAULT '[]'::jsonb NOT NULL,
    impact jsonb DEFAULT '{}'::jsonb NOT NULL,
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    applied_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_proposal_status CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'applied'::character varying, 'rejected'::character varying, 'expired'::character varying])::text[])))
);
ALTER TABLE public.trip_proposal ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.trip_proposal_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.user_preference (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    kind character varying(32) NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_user_preference_kind CHECK (((kind)::text = ANY (ARRAY[('pref_tags'::character varying)::text, ('traveler_template'::character varying)::text])))
);
ALTER TABLE public.user_preference ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.user_preference_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
CREATE TABLE public.verification_code (
    id bigint NOT NULL,
    phone_hash character(64) NOT NULL,
    code character varying(8) NOT NULL,
    scene character varying(16) DEFAULT 'login'::character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    attempts smallint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_verification_scene CHECK (((scene)::text = ANY ((ARRAY['login'::character varying, 'rebind'::character varying, 'deactivate'::character varying])::text[])))
);
ALTER TABLE public.verification_code ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.verification_code_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);
ALTER TABLE ONLY public.admin_permission
    ADD CONSTRAINT admin_permission_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.admin_role
    ADD CONSTRAINT admin_role_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.admin_user
    ADD CONSTRAINT admin_user_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.admin_user_role
    ADD CONSTRAINT admin_user_role_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.analytics_event
    ADD CONSTRAINT analytics_event_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.chat_session
    ADD CONSTRAINT chat_session_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.content_issue
    ADD CONSTRAINT content_issue_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.destination
    ADD CONSTRAINT destination_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.external_link
    ADD CONSTRAINT external_link_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.favorite
    ADD CONSTRAINT favorite_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.guide_import
    ADD CONSTRAINT guide_import_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.metric_definition
    ADD CONSTRAINT metric_definition_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.poi_field_source
    ADD CONSTRAINT poi_field_source_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.poi
    ADD CONSTRAINT poi_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.poi_tag
    ADD CONSTRAINT poi_tag_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.reason_rule
    ADD CONSTRAINT reason_rule_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.role_permission
    ADD CONSTRAINT role_permission_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);
ALTER TABLE ONLY public.sync_batch
    ADD CONSTRAINT sync_batch_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tag
    ADD CONSTRAINT tag_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tip_dismissal
    ADD CONSTRAINT tip_dismissal_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tip
    ADD CONSTRAINT tip_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tip_target
    ADD CONSTRAINT tip_target_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tip_trigger
    ADD CONSTRAINT tip_trigger_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip_change_log
    ADD CONSTRAINT trip_change_log_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip_checklist_item
    ADD CONSTRAINT trip_checklist_item_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip_city_segment
    ADD CONSTRAINT trip_city_segment_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip_day
    ADD CONSTRAINT trip_day_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip_invitation
    ADD CONSTRAINT trip_invitation_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip_member
    ADD CONSTRAINT trip_member_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip_node
    ADD CONSTRAINT trip_node_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip
    ADD CONSTRAINT trip_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.trip_proposal
    ADD CONSTRAINT trip_proposal_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.user_preference
    ADD CONSTRAINT user_preference_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.verification_code
    ADD CONSTRAINT verification_code_pkey PRIMARY KEY (id);
CREATE INDEX idx_app_user_status ON public.app_user USING btree (status, created_at DESC);
CREATE INDEX idx_audit_actor ON public.audit_log USING btree (actor_id, created_at DESC);
CREATE INDEX idx_audit_created ON public.audit_log USING btree (created_at DESC);
CREATE INDEX idx_audit_target ON public.audit_log USING btree (target_type, target_id);
CREATE INDEX idx_change_trip ON public.trip_change_log USING btree (trip_id, created_at DESC);
CREATE INDEX idx_chat_user ON public.chat_session USING btree (user_id, created_at DESC);
CREATE INDEX idx_checklist_trip ON public.trip_checklist_item USING btree (trip_id, sort_order);
CREATE INDEX idx_destination_hot ON public.destination USING btree (status, is_hot, sort_order);
CREATE INDEX idx_event_name_time ON public.analytics_event USING btree (event_name, occurred_at DESC);
CREATE INDEX idx_event_user_time ON public.analytics_event USING btree (user_id, occurred_at DESC);
CREATE INDEX idx_favorite_user ON public.favorite USING btree (user_id, created_at DESC);
CREATE INDEX idx_field_calibrated ON public.poi_field_source USING btree (field_name) WHERE (manual_value IS NOT NULL);
CREATE INDEX idx_guide_user ON public.guide_import USING btree (user_id, created_at DESC);
CREATE INDEX idx_invitation_trip ON public.trip_invitation USING btree (trip_id, status);
CREATE INDEX idx_issue_open ON public.content_issue USING btree (status, issue_type, detected_at DESC);
CREATE INDEX idx_issue_poi ON public.content_issue USING btree (poi_id);
CREATE INDEX idx_link_check ON public.external_link USING btree (status, last_checked_at);
CREATE INDEX idx_link_poi ON public.external_link USING btree (poi_id);
CREATE INDEX idx_member_user ON public.trip_member USING btree (user_id, joined_at DESC);
CREATE INDEX idx_node_poi ON public.trip_node USING btree (poi_id) WHERE (poi_id IS NOT NULL);
CREATE INDEX idx_node_trip ON public.trip_node USING btree (trip_id, trip_day_id, seq);
CREATE INDEX idx_poi_city_type ON public.poi USING btree (destination_id, poi_type, status);
CREATE INDEX idx_poi_intro_missing ON public.poi USING btree (destination_id) WHERE ((intro IS NULL) AND ((status)::text = 'visible'::text));
CREATE INDEX idx_poi_intro_status ON public.poi USING btree (intro_status, updated_at DESC);
CREATE INDEX idx_poi_source ON public.poi USING btree (source, created_at DESC);
CREATE INDEX idx_poi_name_trgm ON public.poi USING gin (name public.gin_trgm_ops);
CREATE INDEX idx_poi_tag_tag ON public.poi_tag USING btree (tag_id);
CREATE INDEX idx_proposal_trip ON public.trip_proposal USING btree (trip_id, status);
CREATE INDEX idx_reason_active ON public.reason_rule USING btree (status, priority DESC);
CREATE INDEX idx_segment_trip ON public.trip_city_segment USING btree (trip_id);
CREATE INDEX idx_sync_vendor ON public.sync_batch USING btree (vendor, started_at DESC);
CREATE INDEX idx_tag_domain ON public.tag USING btree (domain, sort_order);
CREATE INDEX idx_tip_status ON public.tip USING btree (status);
CREATE INDEX idx_tip_target_ref ON public.tip_target USING btree (target_type, target_id);
CREATE INDEX idx_trigger_tip ON public.tip_trigger USING btree (tip_id);
CREATE INDEX idx_trip_day_date ON public.trip_day USING btree (trip_id, trip_date);
CREATE INDEX idx_trip_owner ON public.trip USING btree (owner_id, status, start_date DESC);
CREATE INDEX idx_trip_purge ON public.trip USING btree (purge_after) WHERE (deleted_at IS NOT NULL);
CREATE INDEX idx_verification_phone ON public.verification_code USING btree (phone_hash, created_at DESC);
CREATE UNIQUE INDEX uk_admin_role_code ON public.admin_role USING btree (code);
CREATE UNIQUE INDEX uk_admin_user_role ON public.admin_user_role USING btree (admin_user_id, role_id);
CREATE UNIQUE INDEX uk_admin_username ON public.admin_user USING btree (username);
CREATE UNIQUE INDEX uk_app_user_phone_hash ON public.app_user USING btree (phone_hash) WHERE (phone_hash IS NOT NULL);
CREATE UNIQUE INDEX uk_app_user_wechat ON public.app_user USING btree (wechat_openid) WHERE (wechat_openid IS NOT NULL);
CREATE UNIQUE INDEX uk_checklist_trip_title ON public.trip_checklist_item USING btree (trip_id, title);
CREATE UNIQUE INDEX uk_destination_code ON public.destination USING btree (city_code);
CREATE UNIQUE INDEX uk_favorite ON public.favorite USING btree (user_id, target_type, target_id);
CREATE UNIQUE INDEX uk_field_source ON public.poi_field_source USING btree (poi_id, field_name);
CREATE UNIQUE INDEX uk_invitation_code ON public.trip_invitation USING btree (code) WHERE ((status)::text = 'active'::text);
CREATE UNIQUE INDEX uk_member ON public.trip_member USING btree (trip_id, user_id);
CREATE UNIQUE INDEX uk_metric_code ON public.metric_definition USING btree (metric_code);
CREATE UNIQUE INDEX uk_permission_code ON public.admin_permission USING btree (code);
CREATE UNIQUE INDEX uk_poi_tag ON public.poi_tag USING btree (poi_id, tag_id);
CREATE UNIQUE INDEX uk_poi_vendor_ref ON public.poi USING btree (vendor_ref) WHERE (vendor_ref IS NOT NULL);
CREATE UNIQUE INDEX uk_role_permission ON public.role_permission USING btree (role_id, permission_id);
CREATE UNIQUE INDEX uk_segment_seq ON public.trip_city_segment USING btree (trip_id, seq);
CREATE UNIQUE INDEX uk_tag ON public.tag USING btree (domain, name);
CREATE UNIQUE INDEX uk_tip_dismissal ON public.tip_dismissal USING btree (user_id, trip_id, tip_id, dismissed_date);
CREATE UNIQUE INDEX uk_tip_target ON public.tip_target USING btree (tip_id, target_type, target_id);
CREATE UNIQUE INDEX uk_trip_day ON public.trip_day USING btree (trip_id, day_index);
CREATE UNIQUE INDEX uk_user_preference ON public.user_preference USING btree (user_id, kind);
\unrestrict iCgqYiYnrdOfbGe7tfvXqxXih5S4nwDgiBGOJaC7uHRtaBuvP2cXdivvUeHxRdw
