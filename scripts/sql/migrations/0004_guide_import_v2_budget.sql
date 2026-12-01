-- 0004：攻略导入 v2 与预算交通费用
-- 对应 docs/design/06.攻略导入改版设计.md §12

-- 1) 攻略解析记录补充城市与天数推断，便于复盘与统计
ALTER TABLE public.guide_import
    ADD COLUMN IF NOT EXISTS city_guess jsonb DEFAULT '[]'::jsonb NOT NULL,
    ADD COLUMN IF NOT EXISTS day_count_guess smallint;

-- 2) 高德 POI id 去重：同一个高德 POI 只能是同一条内容
CREATE UNIQUE INDEX IF NOT EXISTS uk_poi_vendor_ref
    ON public.poi USING btree (vendor_ref)
    WHERE (vendor_ref IS NOT NULL);

-- 3) 后台核对导入来源
CREATE INDEX IF NOT EXISTS idx_poi_source
    ON public.poi USING btree (source, created_at DESC);

-- 4) 交通费用进入预算（D15）
ALTER TABLE public.trip_node
    ADD COLUMN IF NOT EXISTS transport_cost numeric(10,2) DEFAULT 0 NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ck_node_transport_cost'
    ) THEN
        ALTER TABLE public.trip_node
            ADD CONSTRAINT ck_node_transport_cost CHECK (transport_cost >= 0);
    END IF;
END
$$;
