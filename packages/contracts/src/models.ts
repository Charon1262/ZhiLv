/**
 * 领域模型类型（对应 docs/design/04.API接口设计.md §3 的响应体）。
 * 只放三个端共用的结构，模块内部 DTO 不放这里。
 */

import type { InputSource, MemberRole, NodeSource, NodeType, TimeConfidence } from './enums';

export interface Travelers {
  adults: number;
  children?: number;
  elders?: number;
  relation?: string;
}

export interface Prefs {
  crowd?: string[];
  interest?: string[];
  pace?: string[];
  budget?: string[];
}

/**
 * 攻略导入带来的行程锚点（M06 → M07）。
 * 表单与对话入口不传，保持 BR-14「三入口归一」不变。
 */
export interface AnchorPlace {
  /** 核验通过并入库后有值；未核实点位为 null，按占位节点排入 */
  poiId: number | null;
  name: string;
  type: 'sight' | 'food' | 'stay';
  cityCode: string;
  /** 攻略里明确的第几天 */
  dayIndex: number | null;
  /** 攻略内出现顺序 */
  orderIndex: number;
  suggestedMinutes: number | null;
  estimatedCost: string | null;
  /** 高德核验是否通过；false 时节点标「未核实」 */
  verified: boolean;
}

/** 条件对象：表单 / 对话 / 导入三种入口统一收敛到这里 */
export interface Condition {
  destinations: string[];
  startDate: string;
  dayCount: number;
  travelers: Travelers;
  budgetAmount: string;
  budgetEstimated?: boolean;
  prefs?: Prefs;
  mustVisit?: number[];
  /** 攻略锚点；表单/对话入口为空 */
  anchorPlaces?: AnchorPlace[];
  /** 来源是攻略导入时带上解析记录 id，生成成功后回填 guide_import.trip_id */
  guideImportId?: number;
}

export interface ConstraintItem {
  name: string;
  satisfied: boolean;
  gap?: string;
  reason?: string;
}

export interface Downgrade {
  from: string;
  to: string;
  saved: string;
}

export interface ConstraintReport {
  items: ConstraintItem[];
  downgrades?: Downgrade[];
  concessions?: Array<{ at: string; by: number; detail: string }>;
}

/** 预算四类目（M07 / M08）：让用户看清钱花在哪 */
export interface BudgetBreakdown {
  sight: string;
  food: string;
  stay: string;
  transport: string;
}

export interface BudgetSummary {
  amount: string;
  spent: string;
  remaining: string;
  isEstimated: boolean;
  breakdown: BudgetBreakdown;
}

export interface Transport {
  mode: string;
  minutes: number;
}

export interface TripNode {
  id: number;
  seq: number;
  nodeType: NodeType;
  poiId?: number | null;
  name: string;
  startTime?: string | null;
  endTime?: string | null;
  durationMinutes?: number | null;
  costAmount: string;
  /** 到这一站的交通费用（§10.1 费率表算出） */
  transportCost: string;
  transport?: Transport | null;
  timeConfidence: TimeConfidence;
  reasonText?: string | null;
  sourceType: NodeSource;
  isPendingInfo: boolean;
  /** 关联点位的展示信息；自定义节点（poiId 为空）时为 null */
  coverUrl?: string | null;
  openHours?: string | null;
  address?: string | null;
  tags?: string[];
  /** 点位人均价，用于卡片上的「门票/人均」展示 */
  avgCost?: string | null;
  /**
   * 关联点位的坐标（GCJ-02，BR-21）；由 poi.lat/lng 派生，不单独存储。
   * 自定义节点、攻略未核实占位节点、内容缺坐标时均为 null。
   */
  coordinate?: Coordinate | null;
}

/** 地图坐标：GCJ-02（高德坐标系），见 BR-21 */
export interface Coordinate {
  lat: number;
  lng: number;
}

export interface TripDay {
  id: number;
  dayIndex: number;
  date: string;
  cityLabel: string;
  citySegmentId: number;
  dayCost: string;
  nodes: TripNode[];
}

export interface TripMember {
  userId: number;
  role: MemberRole;
  nickname: string;
}

export interface TripSummary {
  id: number;
  title: string;
  status: string;
  startDate: string;
  dayCount: number;
  budgetAmount: string;
  spentAmount: string;
  inputSource: InputSource;
}

export interface TripDetail extends TripSummary {
  endDate: string;
  /** 城市名串联，便于列表与详情头部展示 */
  cities: string;
  condition: Condition;
  travelers: Travelers;
  budget: BudgetSummary;
  constraintReport: ConstraintReport;
  days: TripDay[];
  members: TripMember[];
  myRole: MemberRole;
  canEdit: boolean;
}

/** 生成任务状态（异步任务，见 04 §1.6） */
export interface TaskState<T = unknown> {
  taskId: number;
  status: 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress?: number;
  stage?: string;
  result?: T;
  error?: { code: number; message: string };
}

/** AI 改动提案（BR-17：未确认不写行程） */
export interface ProposalChange {
  op: 'add' | 'remove' | 'replace' | 'move' | 'time';
  dayIndex: number;
  nodeId?: number;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export interface Proposal {
  id: number;
  status: string;
  changes: ProposalChange[];
  impact: {
    budgetDelta: string;
    affectsOtherDays: boolean;
    constraintBreach: boolean;
  };
}
