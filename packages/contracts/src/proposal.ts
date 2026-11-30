/**
 * AI 调整提案（M09）契约。
 * 模型只产出「变更清单」，由服务端校验后确定性执行，模型不直接改数据。
 */

import { z } from 'zod';

export const createProposalSchema = z.object({
  instruction: z.string().trim().min(2, '请描述你想要的调整').max(200),
});

export const proposalChangeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('replace_poi'),
    nodeId: z.number().int().positive(),
    poiId: z.number().int().positive(),
    reason: z.string().trim().max(60).optional(),
  }),
  z.object({
    type: z.literal('shift_time'),
    nodeId: z.number().int().positive(),
    minutes: z.number().int().min(-180).max(180),
    reason: z.string().trim().max(60).optional(),
  }),
  z.object({
    type: z.literal('remove_node'),
    nodeId: z.number().int().positive(),
    reason: z.string().trim().max(60).optional(),
  }),
]);

export const proposalModelSchema = z.object({
  summary: z.string().trim().max(200),
  changes: z.array(proposalChangeSchema).min(0).max(10),
});

export type ProposalAction = z.infer<typeof proposalChangeSchema>;
export type ProposalModelOutput = z.infer<typeof proposalModelSchema>;
export type CreateProposalInput = z.infer<typeof createProposalSchema>;

export interface ProposalImpact {
  budgetAmount: string;
  costBefore: string;
  costAfter: string;
  note: string;
}

export interface ProposalDetail {
  id: number;
  tripId: number;
  instructionText: string;
  summary: string;
  changes: Array<ProposalAction & { display: string }>;
  impact: ProposalImpact;
  status: 'pending' | 'applied' | 'rejected' | 'expired';
  createdAt: string;
  appliedAt: string | null;
}
