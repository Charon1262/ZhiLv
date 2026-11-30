/** 批量补全坐标的结果（M14 内容库维护） */
export interface GeocodeResult {
  /** 是否配置了地图服务；未配置时其余字段无意义 */
  configured: boolean;
  /** 本次处理的条数 */
  total: number;
  /** 成功写入坐标的条数 */
  filled: number;
  failed: number;
  /** 查不到坐标的条数（地址不含道路信息时常见） */
  skipped: number;
  failures: Array<{ id: number; name: string; reason: string }>;
}