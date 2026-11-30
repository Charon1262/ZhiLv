/** 用第三方地图补齐内容字段的结果（M14 内容库维护） */
export interface EnrichResult {
  configured: boolean;
  /** 参与处理的点位数量 */
  total: number;
  /** 补到地址的数量 */
  addressFilled: number;
  /** 补到营业时间的数量 */
  hoursFilled: number;
  /** 新增的外部链接条数 */
  linksAdded: number;
  /** 高德也查不到的 */
  missed: Array<{ id: number; name: string }>;
}