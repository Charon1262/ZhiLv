export interface PoiCandidate {
  id: number;
  type: 'sight' | 'food' | 'stay';
  name: string;
  openHours: string | null;
  suggestedMinutes: number;
  /** 人均价格；住宿为每晚房价 */
  avgCost: number;
  /** 四域标签名（BR-07），用于偏好打分与推荐理由 */
  tags: string[];
  /** 坐标；为空时交通耗时退回固定值 */
  lat: number | null;
  lng: number | null;
}

export interface ReasonRule {
  combo: Record<string, string[]>;
  text: string;
  priority: number;
}