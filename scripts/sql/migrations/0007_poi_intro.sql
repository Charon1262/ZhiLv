-- =====================================================================
-- 知旅 · 0007 景点图文补全
--
-- 对应 docs/design/08.景点图文补全设计.md §12
--
-- 说明：
--   1. 图片来自高德实时接口，按协议 3.5 不落库、不缓存，因此本迁移只加介绍相关列；
--   2. 「是否上线」只看 poi.intro 是否为空，与 intro_status 解耦——
--      重写已上线点位时，线上旧文案保留到新稿通过审核；
--   3. intro_status 只描述草稿区状态：pending 必须有草稿，防止「待审但无内容」的僵尸行。
-- =====================================================================

-- 1) 生效介绍：null = 未上线；非空 = 已上线
ALTER TABLE public.poi ADD COLUMN IF NOT EXISTS intro text;

-- 2) 待审草稿：仅 pending / rejected 时有值
ALTER TABLE public.poi ADD COLUMN IF NOT EXISTS intro_draft text;

-- 3) 草稿状态
ALTER TABLE public.poi
    ADD COLUMN IF NOT EXISTS intro_status varchar(16) DEFAULT 'none' NOT NULL;

-- 4) 生成与审核留痕
ALTER TABLE public.poi
    ADD COLUMN IF NOT EXISTS intro_generated_at timestamp with time zone,
    ADD COLUMN IF NOT EXISTS intro_reviewed_by bigint,
    ADD COLUMN IF NOT EXISTS intro_reviewed_at timestamp with time zone;

-- 5) 约束：状态取值 + pending 必须有草稿
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_poi_intro_status'
    ) THEN
        ALTER TABLE public.poi ADD CONSTRAINT ck_poi_intro_status
            CHECK (intro_status IN ('none', 'pending', 'rejected'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_poi_intro_draft'
    ) THEN
        ALTER TABLE public.poi ADD CONSTRAINT ck_poi_intro_draft
            CHECK (intro_status <> 'pending' OR intro_draft IS NOT NULL);
    END IF;
END
$$;

-- 6) 后台待审列表：按状态 + 更新时间倒序
CREATE INDEX IF NOT EXISTS idx_poi_intro_status
    ON public.poi USING btree (intro_status, updated_at DESC);

-- 7) 批量选点：只扫某城市还没有介绍的可见点位（部分索引，避免全表）
CREATE INDEX IF NOT EXISTS idx_poi_intro_missing
    ON public.poi USING btree (destination_id)
    WHERE (intro IS NULL AND status = 'visible');
