-- =====================================================================
-- 知旅 · 基线迁移（0001）
--
-- 内容等于建库时的初始结构快照，对应 docs/design/03.数据库设计.md。
-- 之后的任何结构变更都必须新增 0003_xxx.sql 这类文件，禁止直接改本文件。
-- 说明：本文件与 scripts/sql/schema.sql 的前半部分保持一致（schema.sql 仅供查阅）。
-- =====================================================================
-- =====================================================================
-- 知旅 · 数据库 Schema（PostgreSQL 16）
-- 版本：v1.0 ／ 对应设计：docs/design/03.数据库设计.md
--
-- 规范遵循（docs/rules/database-rules.md）：
--   1) 表名、字段名统一 snake_case、单数
--   2) 主键统一 bigint 自增（identity），字段名 id
--   3) 逻辑关联用 xxx_id 字段，禁止物理外键（本文件不含任何 FOREIGN KEY）
--   4) 金额 numeric(10,2)；时间 timestamptz（UTC 存储）
--   5) 状态字段一律 varchar + CHECK 约束，取值有限且有注释
--   6) 业务唯一性用唯一索引表达
--   7) 不使用保留字作为对象名（用户表命名为 app_user，避免 user）
-- =====================================================================

-- 中文模糊搜索扩展（设计 §8 DB-02 已确认启用）
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------
-- D1 用户与身份（M01 / M02 / M18）
-- ---------------------------------------------------------------------

-- 账号主体。手机号以“密文 + HMAC 索引”双列存储（ADR-12）：
--   phone_cipher 用于展示与回填，phone_hash 用于唯一性与精确查询。
create table app_user (
    id                    bigint generated always as identity primary key,
    phone_cipher          text,
    phone_hash            char(64),
    wechat_openid         varchar(64),
    nickname              varchar(64),
    avatar_url            text,
    status                varchar(16)    not null default 'active',
    agreement_version     varchar(32),
    agreement_accepted_at timestamptz,
    last_login_at         timestamptz,
    deletion_requested_at timestamptz,
    deletion_due_at       timestamptz,
    anonymized_at         timestamptz,
    created_at            timestamptz    not null default now(),
    updated_at            timestamptz    not null default now(),
    constraint ck_app_user_status
        check (status in ('active', 'disabled', 'deactivated')),
    -- 匿名化后手机号双列置空，释放唯一索引，允许该手机号重新注册
    constraint ck_app_user_phone
        check (anonymized_at is not null
               or (phone_cipher is not null and phone_hash is not null))
);
create unique index uk_app_user_phone_hash on app_user (phone_hash)
    where phone_hash is not null;
create unique index uk_app_user_wechat on app_user (wechat_openid)
    where wechat_openid is not null;
create index idx_app_user_status on app_user (status, created_at desc);
comment on table app_user is '游客账号主体；注销 7 天冷静期后匿名化，行保留以支撑协作行程展示';

-- 偏好预设：常用标签、同行人模板（FR-USER-02）。一类只保留一条。
create table user_preference (
    id         bigint generated always as identity primary key,
    user_id    bigint       not null,
    kind       varchar(32)  not null,
    payload    jsonb        not null default '{}'::jsonb,
    created_at timestamptz  not null default now(),
    updated_at timestamptz  not null default now(),
    constraint ck_user_preference_kind check (kind in ('pref_tags', 'traveler_template'))
);
create unique index uk_user_preference on user_preference (user_id, kind);

-- 登录验证码（当前为固定测试码，接入短信后复用同表，ADR-13）
create table verification_code (
    id         bigint generated always as identity primary key,
    phone_hash char(64)    not null,
    code       varchar(8)  not null,
    scene      varchar(16) not null default 'login',
    expires_at timestamptz not null,
    used_at    timestamptz,
    attempts   smallint    not null default 0,
    created_at timestamptz not null default now(),
    constraint ck_verification_scene check (scene in ('login', 'rebind', 'deactivate'))
);
create index idx_verification_phone on verification_code (phone_hash, created_at desc);

-- ---------------------------------------------------------------------
-- D2 规划（M04–M09）
-- ---------------------------------------------------------------------

-- 行程：系统唯一的核心聚合。草稿仅创建者可见（BR-18）；无人接手时归档只读（BR-20）。
create table trip (
    id                    bigint generated always as identity primary key,
    owner_id              bigint         not null,
    title                 varchar(128)   not null,
    status                varchar(16)    not null default 'draft',
    input_source          varchar(16)    not null default 'form',
    start_date            date           not null,
    end_date              date           not null,
    day_count             smallint       not null,
    city_count            smallint       not null default 1,
    travelers             jsonb          not null default '{}'::jsonb,
    budget_amount         numeric(10, 2) not null,
    budget_is_estimated   boolean        not null default false,
    condition_snapshot    jsonb          not null default '{}'::jsonb,
    constraint_report     jsonb          not null default '{}'::jsonb,
    saved_at              timestamptz,
    archived_at           timestamptz,
    deleted_at            timestamptz,
    purge_after           timestamptz,
    created_at            timestamptz    not null default now(),
    updated_at            timestamptz    not null default now(),
    constraint ck_trip_status
        check (status in ('draft', 'confirmed', 'archived', 'deleted')),
    constraint ck_trip_input_source
        check (input_source in ('form', 'chat', 'import')),
    constraint ck_trip_budget check (budget_amount >= 0),
    constraint ck_trip_date check (end_date >= start_date)
);
create index idx_trip_owner on trip (owner_id, status, start_date desc);
create index idx_trip_purge on trip (purge_after) where deleted_at is not null;
comment on table trip is '一次出行的方案；condition_snapshot 存条件对象，constraint_report 存约束满足报告';

-- 城市段：多城行程按城市划分的连续日期区间
create table trip_city_segment (
    id         bigint generated always as identity primary key,
    trip_id    bigint      not null,
    city_code  varchar(16) not null,
    city_name  varchar(64) not null,
    seq        smallint    not null,
    start_date date        not null,
    end_date   date        not null,
    created_at timestamptz not null default now(),
    constraint ck_segment_date check (end_date >= start_date)
);
create unique index uk_segment_seq on trip_city_segment (trip_id, seq);
create index idx_segment_trip on trip_city_segment (trip_id);

-- 天：时间轴的容器。转移日（D2 上海→苏州）归属规则见设计文档 8.2
create table trip_day (
    id              bigint generated always as identity primary key,
    trip_id         bigint       not null,
    day_index       smallint     not null,
    trip_date       date         not null,
    city_segment_id bigint       not null,
    city_label      varchar(64)  not null,
    day_cost        numeric(10, 2) not null default 0,
    note            varchar(255),
    created_at      timestamptz  not null default now(),
    constraint ck_trip_day_index check (day_index >= 1)
);
create unique index uk_trip_day on trip_day (trip_id, day_index);
create index idx_trip_day_date on trip_day (trip_id, trip_date);

-- 节点：时间轴上的一个活动
create table trip_node (
    id                  bigint generated always as identity primary key,
    trip_id             bigint         not null,
    trip_day_id         bigint         not null,
    seq                 smallint       not null,
    node_type           varchar(16)    not null,
    poi_id              bigint,
    name                varchar(128)   not null,
    start_time          time,
    end_time            time,
    duration_minutes    smallint,
    cost_amount         numeric(10, 2) not null default 0,
    transport_mode      varchar(16),
    transport_minutes   smallint,
    time_confidence     varchar(16)    not null default 'estimate',
    reason_text         varchar(255),
    source_type         varchar(16)    not null default 'system',
    is_pending_info     boolean        not null default false,
    remark              varchar(255),
    created_at          timestamptz    not null default now(),
    updated_at          timestamptz    not null default now(),
    constraint ck_node_type
        check (node_type in ('sight', 'food', 'stay', 'transport')),
    constraint ck_node_confidence
        check (time_confidence in ('verified', 'estimate')),
    constraint ck_node_source
        check (source_type in ('system', 'guide', 'manual', 'favorite')),
    constraint ck_node_cost check (cost_amount >= 0)
);
create index idx_node_trip on trip_node (trip_id, trip_day_id, seq);
create index idx_node_poi on trip_node (poi_id) where poi_id is not null;
comment on table trip_node is '时间轴节点；is_pending_info 用于攻略导入的“待补全”占位';

-- 协作成员（BR-10：行程仅参与者可见）
create table trip_member (
    id         bigint generated always as identity primary key,
    trip_id    bigint      not null,
    user_id    bigint      not null,
    role       varchar(16) not null default 'member',
    joined_at  timestamptz not null default now(),
    removed_at timestamptz,
    constraint ck_member_role check (role in ('owner', 'member'))
);
create unique index uk_member on trip_member (trip_id, user_id);
create index idx_member_user on trip_member (user_id, joined_at desc);

-- 邀请码（BR-08：≤6 人、7 天有效、可重置）
create table trip_invitation (
    id          bigint generated always as identity primary key,
    trip_id     bigint      not null,
    code        varchar(16) not null,
    created_by  bigint      not null,
    max_members smallint    not null default 6,
    used_count  smallint    not null default 0,
    expires_at  timestamptz not null,
    status      varchar(16) not null default 'active',
    created_at  timestamptz not null default now(),
    constraint ck_invitation_status
        check (status in ('active', 'expired', 'revoked'))
);
create unique index uk_invitation_code on trip_invitation (code) where status = 'active';
create index idx_invitation_trip on trip_invitation (trip_id, status);

-- 行程变更记录（BR-19：独立于操作日志，仅行程参与者可见）
create table trip_change_log (
    id             bigint generated always as identity primary key,
    trip_id        bigint      not null,
    actor_id       bigint      not null,
    actor_role     varchar(16) not null,
    change_type    varchar(32) not null,
    target_node_id bigint,
    source         varchar(16) not null default 'manual',
    before_data    jsonb,
    after_data     jsonb,
    created_at     timestamptz not null default now(),
    constraint ck_change_type check (change_type in (
        'node_add', 'node_remove', 'node_replace', 'node_move',
        'node_time', 'condition_change', 'member_change',
        'owner_transfer', 'archive', 'ai_proposal')),
    constraint ck_change_source check (source in ('manual', 'assistant'))
);
create index idx_change_trip on trip_change_log (trip_id, created_at desc);

-- AI 调整提案（BR-17：提案制，未确认不写行程）
create table trip_proposal (
    id               bigint generated always as identity primary key,
    trip_id          bigint      not null,
    initiator_id     bigint      not null,
    instruction_text varchar(500) not null,
    changes          jsonb       not null default '[]'::jsonb,
    impact           jsonb       not null default '{}'::jsonb,
    status           varchar(16) not null default 'pending',
    applied_at       timestamptz,
    created_at       timestamptz not null default now(),
    constraint ck_proposal_status
        check (status in ('pending', 'applied', 'rejected', 'expired'))
);
create index idx_proposal_trip on trip_proposal (trip_id, status);

-- 对话式规划会话（BR-15：确认后才可生成）
create table chat_session (
    id                 bigint generated always as identity primary key,
    user_id            bigint      not null,
    trip_id            bigint,
    messages           jsonb       not null default '[]'::jsonb,
    parsed_condition   jsonb       not null default '{}'::jsonb,
    turn_count         smallint    not null default 0,
    status             varchar(16) not null default 'active',
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now(),
    constraint ck_chat_status
        check (status in ('active', 'confirmed', 'abandoned'))
);
create index idx_chat_user on chat_session (user_id, created_at desc);

-- 攻略导入记录（BR-16：不保存原文，只存解析结果与统计）
create table guide_import (
    id              bigint generated always as identity primary key,
    user_id         bigint      not null,
    trip_id         bigint,
    source_type     varchar(16) not null,
    char_count      integer     not null default 0,
    extracted       jsonb       not null default '[]'::jsonb,
    accepted_count  smallint    not null default 0,
    created_at      timestamptz not null default now(),
    constraint ck_guide_source check (source_type in ('text', 'link'))
);
create index idx_guide_user on guide_import (user_id, created_at desc);
comment on table guide_import is '不落原文（BR-16）；extracted 仅存解析出的点位与出处片段';

-- ---------------------------------------------------------------------
-- D3 旅行服务（M10–M13）
-- ---------------------------------------------------------------------

-- 统一收藏（DQ-06：行程与「我的行程·已收藏」是同一份）
create table favorite (
    id          bigint generated always as identity primary key,
    user_id     bigint      not null,
    target_type varchar(16) not null,
    target_id   bigint      not null,
    note        varchar(255),
    category    varchar(32),
    created_at  timestamptz not null default now(),
    constraint ck_favorite_target check (target_type in ('poi', 'trip'))
);
create unique index uk_favorite on favorite (user_id, target_type, target_id);
create index idx_favorite_user on favorite (user_id, created_at desc);

-- 场景贴士关闭记录（FR-TIP-03：仅对本人、当天不重复）
create table tip_dismissal (
    id             bigint generated always as identity primary key,
    user_id        bigint      not null,
    trip_id        bigint      not null,
    tip_id         bigint      not null,
    dismissed_date date        not null,
    created_at     timestamptz not null default now()
);
create unique index uk_tip_dismissal on tip_dismissal (user_id, trip_id, tip_id, dismissed_date);

-- 导出记录（FR-EXP-03）
create table export_record (
    id         bigint generated always as identity primary key,
    trip_id    bigint      not null,
    user_id    bigint      not null,
    file_path  text        not null,
    file_size  integer,
    created_at timestamptz not null default now()
);
create index idx_export_trip on export_record (trip_id, created_at desc);

-- ---------------------------------------------------------------------
-- D4 内容供给（M14–M17）
-- ---------------------------------------------------------------------

-- 目的地 / 城市（含开通开关，FR-ADM-01）
create table destination (
    id          bigint generated always as identity primary key,
    city_code   varchar(16) not null,
    name        varchar(64) not null,
    province    varchar(32),
    status      varchar(16) not null default 'open',
    is_hot      boolean     not null default false,
    sort_order  integer     not null default 0,
    center_lat  numeric(9, 6),
    center_lng  numeric(9, 6),
    cover_url   text,
    intro       text,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    constraint ck_destination_status check (status in ('open', 'closed'))
);
create unique index uk_destination_code on destination (city_code);
create index idx_destination_hot on destination (status, is_hot, sort_order);

-- 内容主体：景点 / 餐饮 / 住宿统一建模，差异字段放 extra
create table poi (
    id                 bigint generated always as identity primary key,
    destination_id     bigint       not null,
    poi_type           varchar(16)  not null,
    name               varchar(128) not null,
    address            varchar(255),
    lat                numeric(9, 6),
    lng                numeric(9, 6),
    open_hours         varchar(128),
    suggested_minutes  smallint,
    avg_cost           numeric(10, 2),
    cover_url          text,
    images             jsonb        not null default '[]'::jsonb,
    extra              jsonb        not null default '{}'::jsonb,
    status             varchar(16)  not null default 'visible',
    source             varchar(16)  not null default 'vendor',
    vendor_ref         varchar(64),
    completeness_score smallint     not null default 0,
    last_synced_at     timestamptz,
    created_at         timestamptz  not null default now(),
    updated_at         timestamptz  not null default now(),
    constraint ck_poi_type check (poi_type in ('sight', 'food', 'stay')),
    constraint ck_poi_status check (status in ('visible', 'offline')),
    constraint ck_poi_source check (source in ('vendor', 'manual', 'import')),
    constraint ck_poi_score check (completeness_score between 0 and 100)
);
create unique index uk_poi_vendor_ref on poi (vendor_ref) where vendor_ref is not null;
create index idx_poi_city_type on poi (destination_id, poi_type, status);
create index idx_poi_name_trgm on poi using gin (name gin_trgm_ops);
comment on table poi is '景点/餐饮/住宿统一表；下架用 status，不物理删除（BR-06）';

-- 字段级来源与人工覆盖层（BR-05：人工校准永久优先）
create table poi_field_source (
    id            bigint generated always as identity primary key,
    poi_id        bigint       not null,
    field_name    varchar(64)  not null,
    source_value  text,
    manual_value  text,
    calibrated_by bigint,
    calibrated_at timestamptz,
    updated_at    timestamptz  not null default now()
);
create unique index uk_field_source on poi_field_source (poi_id, field_name);
create index idx_field_calibrated on poi_field_source (field_name) where manual_value is not null;
comment on table poi_field_source is '有 manual_value 即视为已人工校准，同步不得覆盖（BR-05）';

-- 分域标签（BR-07：人群/兴趣/节奏/预算档四域独立）
create table tag (
    id         bigint generated always as identity primary key,
    domain     varchar(16) not null,
    name       varchar(32) not null,
    sort_order integer     not null default 0,
    status     varchar(16) not null default 'active',
    created_at timestamptz not null default now(),
    constraint ck_tag_domain check (domain in ('crowd', 'interest', 'pace', 'budget')),
    constraint ck_tag_status check (status in ('active', 'disabled'))
);
create unique index uk_tag on tag (domain, name);
create index idx_tag_domain on tag (domain, sort_order);

create table poi_tag (
    id         bigint generated always as identity primary key,
    poi_id     bigint      not null,
    tag_id     bigint      not null,
    created_at timestamptz not null default now()
);
create unique index uk_poi_tag on poi_tag (poi_id, tag_id);
create index idx_poi_tag_tag on poi_tag (tag_id);

-- 推荐理由文案规则（FR-ADM-09 / BR-12：标签组合映射为固定短句）
create table reason_rule (
    id         bigint generated always as identity primary key,
    combo       jsonb        not null,
    reason_text varchar(64)  not null,
    priority   integer      not null default 0,
    status     varchar(16)  not null default 'active',
    created_at timestamptz  not null default now(),
    constraint ck_reason_status check (status in ('active', 'disabled'))
);
create index idx_reason_active on reason_rule (status, priority desc);

-- 待校准 / 异常清单（FR-ADM-05）
create table content_issue (
    id          bigint generated always as identity primary key,
    poi_id      bigint      not null,
    issue_type  varchar(32) not null,
    detail      varchar(255),
    status      varchar(16) not null default 'open',
    detected_at timestamptz not null default now(),
    resolved_by bigint,
    resolved_at timestamptz,
    constraint ck_issue_type check (issue_type in (
        'missing_field', 'duplicate', 'link_broken', 'rating_abnormal', 'unverified')),
    constraint ck_issue_status check (status in ('open', 'resolved', 'ignored'))
);
create index idx_issue_open on content_issue (status, issue_type, detected_at desc);
create index idx_issue_poi on content_issue (poi_id);

-- 外链（FR-ADM-13–15）
create table external_link (
    id              bigint generated always as identity primary key,
    poi_id          bigint      not null,
    platform        varchar(32) not null,
    url             text        not null,
    link_type       varchar(16) not null default 'info',
    status          varchar(16) not null default 'unknown',
    last_checked_at timestamptz,
    created_at      timestamptz not null default now(),
    constraint ck_link_type check (link_type in ('booking', 'ticket', 'info')),
    constraint ck_link_status check (status in ('valid', 'invalid', 'unknown'))
);
create index idx_link_poi on external_link (poi_id);
create index idx_link_check on external_link (status, last_checked_at);

-- 贴士素材（FR-ADM-10）
create table tip (
    id         bigint generated always as identity primary key,
    title      varchar(128) not null,
    content    text         not null,
    image_url  text,
    status     varchar(16)  not null default 'online',
    created_at timestamptz  not null default now(),
    updated_at timestamptz  not null default now(),
    constraint ck_tip_status check (status in ('online', 'offline'))
);
create index idx_tip_status on tip (status);

-- 贴士挂载对象
create table tip_target (
    id          bigint generated always as identity primary key,
    tip_id      bigint      not null,
    target_type varchar(16) not null,
    target_id   bigint      not null,
    constraint ck_tip_target_type check (target_type in ('destination', 'poi', 'tag'))
);
create unique index uk_tip_target on tip_target (tip_id, target_type, target_id);
create index idx_tip_target_ref on tip_target (target_type, target_id);

-- 贴士触发条件（人群 / 时段 / 地点类型）
create table tip_trigger (
    id          bigint generated always as identity primary key,
    tip_id      bigint      not null,
    crowd_tag_id bigint,
    time_slot   varchar(16) not null default 'any',
    poi_type    varchar(16),
    priority    integer     not null default 0,
    constraint ck_trigger_slot
        check (time_slot in ('any', 'morning', 'afternoon', 'evening')),
    constraint ck_trigger_poi_type
        check (poi_type is null or poi_type in ('sight', 'food', 'stay'))
);
create index idx_trigger_tip on tip_trigger (tip_id);

-- 三方同步批次（支撑“内容供给健康度”）
create table sync_batch (
    id            bigint generated always as identity primary key,
    vendor        varchar(32) not null,
    started_at    timestamptz not null,
    finished_at   timestamptz,
    total_count   integer     not null default 0,
    updated_count integer     not null default 0,
    skipped_count integer     not null default 0,
    failed_count  integer     not null default 0,
    status        varchar(16) not null default 'running',
    constraint ck_sync_status check (status in ('running', 'success', 'partial', 'failed'))
);
create index idx_sync_vendor on sync_batch (vendor, started_at desc);

-- ---------------------------------------------------------------------
-- D5 运营治理（M18–M20）
-- ---------------------------------------------------------------------

create table admin_user (
    id            bigint generated always as identity primary key,
    username      varchar(64) not null,
    password_hash varchar(255) not null,
    display_name  varchar(64) not null,
    status        varchar(16) not null default 'active',
    last_login_at timestamptz,
    created_at    timestamptz not null default now(),
    constraint ck_admin_status check (status in ('active', 'disabled'))
);
create unique index uk_admin_username on admin_user (username);

create table admin_role (
    id          bigint generated always as identity primary key,
    code        varchar(32) not null,
    name        varchar(64) not null,
    description varchar(255),
    created_at  timestamptz not null default now()
);
create unique index uk_admin_role_code on admin_role (code);

create table admin_permission (
    id     bigint generated always as identity primary key,
    code   varchar(64) not null,
    name   varchar(64) not null,
    module varchar(32) not null
);
create unique index uk_permission_code on admin_permission (code);

create table admin_user_role (
    id            bigint generated always as identity primary key,
    admin_user_id bigint not null,
    role_id       bigint not null
);
create unique index uk_admin_user_role on admin_user_role (admin_user_id, role_id);

create table role_permission (
    id            bigint generated always as identity primary key,
    role_id       bigint not null,
    permission_id bigint not null
);
create unique index uk_role_permission on role_permission (role_id, permission_id);

-- 操作日志（BR-19：只记后台操作与越权，不承载业务变更；留存 180 天）
create table audit_log (
    id          bigint generated always as identity primary key,
    actor_id    bigint,
    actor_type  varchar(16) not null,
    action      varchar(64) not null,
    target_type varchar(32),
    target_id   bigint,
    detail      jsonb       not null default '{}'::jsonb,
    result      varchar(16) not null default 'success',
    ip          varchar(64),
    created_at  timestamptz not null default now(),
    constraint ck_audit_actor check (actor_type in ('admin', 'user', 'system')),
    constraint ck_audit_result check (result in ('success', 'fail'))
);
create index idx_audit_created on audit_log (created_at desc);
create index idx_audit_actor on audit_log (actor_id, created_at desc);
create index idx_audit_target on audit_log (target_type, target_id);

-- 埋点事件
create table analytics_event (
    id          bigint generated always as identity primary key,
    event_name  varchar(64) not null,
    user_id     bigint,
    trip_id     bigint,
    props       jsonb       not null default '{}'::jsonb,
    occurred_at timestamptz not null,
    created_at  timestamptz not null default now()
);
create index idx_event_name_time on analytics_event (event_name, occurred_at desc);
create index idx_event_user_time on analytics_event (user_id, occurred_at desc);

-- 指标口径（FR-ADM-26）
create table metric_definition (
    id           bigint generated always as identity primary key,
    metric_code  varchar(64) not null,
    name         varchar(128) not null,
    formula_text text        not null,
    updated_at   timestamptz not null default now()
);
create unique index uk_metric_code on metric_definition (metric_code);
