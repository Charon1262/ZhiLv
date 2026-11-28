/**
 * 首页聚合（M03）的返回结构。
 * 数据来自三个域：内容（热门目的地）、规划（我的行程 / 上次条件）、旅行服务（贴士）。
 */

import type { Condition } from './models';

export interface HomeDestination {
  id: number;
  name: string;
  cityCode: string;
  intro: string | null;
  coverUrl: string | null;
  poiCount: number;
}

export interface HomeTrip {
  id: number;
  title: string;
  status: string;
  startDate: string;
  dayCount: number;
  spentAmount: string;
  budgetAmount: string;
}

export interface HomeTip {
  id: number;
  title: string;
  imageUrl: string | null;
}

export interface HomePayload {
  /** 上次规划条件，用于「一键复用」（FR-HIST-02） */
  lastCondition: Condition | null;
  /** 最近行程，未登录为空数组 */
  trips: HomeTrip[];
  hotDestinations: HomeDestination[];
  tips: HomeTip[];
}
