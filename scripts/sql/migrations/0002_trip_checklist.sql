-- =====================================================================
-- 知旅 · 0002 行前准备清单
--
-- 按行程生成的行前待办，勾选状态按行程共享给同行人。
-- 唯一索引保证同一行程不会重复生成同一条。
-- =====================================================================
-- ---------- 行前准备清单（M07 补充） ----------
create table if not exists trip_checklist_item (
    id           bigint generated always as identity primary key,
    trip_id      bigint       not null,
    category     varchar(16)  not null,
    title        varchar(128) not null,
    note         text,
    sort_order   integer      not null default 0,
    checked_by   bigint,
    checked_at   timestamptz,
    created_at   timestamptz  not null default now(),
    updated_at   timestamptz  not null default now(),
    constraint ck_checklist_category check (category in ('doc','booking','transport','clothing','gear','other'))
);
create index if not exists idx_checklist_trip on trip_checklist_item (trip_id, sort_order);
create unique index if not exists uk_checklist_trip_title on trip_checklist_item (trip_id, title);
