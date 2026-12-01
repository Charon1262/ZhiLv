-- 0005：预算调整写入行程变更记录（D12 / §10.4）
-- 变更记录的 change_type 白名单补 budget_adjust，否则写库会被 CHECK 拒绝（23514）

ALTER TABLE public.trip_change_log
    DROP CONSTRAINT IF EXISTS ck_change_type;

ALTER TABLE public.trip_change_log
    ADD CONSTRAINT ck_change_type CHECK (
        (change_type)::text = ANY (
            (ARRAY[
                'node_add',
                'node_remove',
                'node_replace',
                'node_move',
                'node_time',
                'condition_change',
                'member_change',
                'owner_transfer',
                'archive',
                'ai_proposal',
                'budget_adjust'
            ])::text[]
        )
    );
