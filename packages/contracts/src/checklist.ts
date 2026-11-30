/**
 * 行前准备清单。
 * 条目由后端按行程条件生成（城市、天数、同行人、季节、内容库信息），
 * 勾选状态按行程共享——同行人看到的是同一份进度。
 */

import { z } from 'zod';

/** 清单分类：证件 / 预订 / 交通 / 穿衣 / 装备 / 其他 */
export const CHECKLIST_CATEGORIES = [
  'doc',
  'booking',
  'transport',
  'clothing',
  'gear',
  'other',
] as const;

export type ChecklistCategory = (typeof CHECKLIST_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<ChecklistCategory, string> = {
  doc: '证件与门票',
  booking: '预订确认',
  transport: '交通',
  clothing: '穿衣与天气',
  gear: '随身装备',
  other: '其他',
};

export const updateChecklistItemSchema = z.object({
  checked: z.boolean(),
});

export type UpdateChecklistItemInput = z.infer<typeof updateChecklistItemSchema>;

export interface ChecklistItem {
  id: number;
  category: ChecklistCategory;
  title: string;
  /** 为什么需要这条，例如「11 月江南早晚 8℃，日间 16℃」 */
  note: string | null;
  checked: boolean;
  /** 勾选人昵称，便于同行人知道谁准备好了 */
  checkedBy: string | null;
  checkedAt: string | null;
}

export interface ChecklistGroup {
  category: ChecklistCategory;
  label: string;
  items: ChecklistItem[];
}

export interface TripChecklist {
  tripId: number;
  /** 已勾选数 */
  done: number;
  total: number;
  groups: ChecklistGroup[];
}
