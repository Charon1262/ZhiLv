/**
 * 规划输入（M04）契约：表单可选项与条件草稿。
 */

import type { AnchorPlace } from './models';
import type { PrefTags } from './profile';

export interface PlanDestinationOption {
  id: number;
  name: string;
  cityCode: string;
  poiCount: number;
}

export interface TagOption {
  id: number;
  name: string;
}

export interface PlanTagGroups {
  crowd: TagOption[];
  interest: TagOption[];
  pace: TagOption[];
  budget: TagOption[];
}

export interface PlanLimits {
  maxDays: number;
  maxDestinations: number;
  maxBudget: string;
  maxTravelers: number;
}

export interface PlanOptions {
  destinations: PlanDestinationOption[];
  tags: PlanTagGroups;
  limits: PlanLimits;
}

/** 表单草稿：本地保存，避免刷新丢失；生成时转成条件对象 */
export interface PlanDraft {
  destinations: string[];
  startDate: string;
  endDate: string;
  travelers: {
    adults: number;
    children: number;
    elders: number;
    relation?: string;
  };
  budgetAmount: string;
  prefTags: PrefTags;
  /** 攻略导入或对话里明确要去的点位（M06） */
  mustVisit?: number[];
  /** 攻略导入带来的锚点；再次生成时按攻略顺序排入 */
  anchorPlaces?: AnchorPlace[];
}
