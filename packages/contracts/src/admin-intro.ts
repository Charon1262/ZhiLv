/**
 * 景点介绍（图文补全）后台契约。
 * 设计见 docs/design/08.景点图文补全设计.md §8.3。
 */

import { z } from 'zod';

/** 介绍草稿状态；是否上线只看 poi.intro 是否为空，与本状态解耦 */
export type IntroStatus = 'none' | 'pending' | 'rejected';

export const introGenerateSchema = z.object({
  destinationId: z.number().int().positive(),
  /** 单选城市批量生成的条数上限，默认 20、最多 50（设计 08 §6.4） */
  limit: z.number().int().min(1).max(50).optional(),
  /** 是否包含已有生效介绍的景点；true 时线上值保留到新稿通过 */
  includeApproved: z.boolean().optional(),
});

export const introReviewSchema = z
  .object({
    action: z.enum(['approve', 'reject']),
    /** 审核人改写后的文本；approve 时生效，60-400 字 */
    text: z.string().trim().min(60).max(400).optional(),
    /** 乐观锁：与库中当前状态不一致时返回 14003 */
    expectedStatus: z.enum(['pending', 'rejected', 'none']),
  })
  .refine((value) => value.action !== 'reject' || value.text === undefined, {
    message: '驳回时不能提交文本',
  });

export type IntroGenerateInput = z.infer<typeof introGenerateSchema>;
export type IntroReviewInput = z.infer<typeof introReviewSchema>;

export interface AdminIntroRow {
  poiId: number;
  name: string;
  poiType: string;
  destinationName: string;
  /** 待审草稿 */
  draft: string | null;
  /** 已上线介绍（重写场景非空） */
  intro: string | null;
  introStatus: IntroStatus;
  generatedAt: string | null;
}

/** 批量生成任务受理结果 */
export interface IntroBatchAccepted {
  taskId: number;
  /** 本次纳入生成的条数；为 0 表示该城市没有待补点位 */
  total: number;
}

export interface IntroReviewResult {
  poiId: number;
  introStatus: IntroStatus;
  intro: string | null;
}
