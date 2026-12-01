/**
 * 天气（C 端展示）。
 *
 * 数据源为 Open-Meteo：免费、无需 Key、返回 7 天逐日预报。
 * 城市用经纬度定位，取自 destination.center_lat / center_lng。
 */

/** WMO 天气码归一化后的展示分类，前端按 icon 渲染，不解析 code */
export type WeatherIcon =
  | 'sunny'
  | 'partly'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder';

export interface WeatherNow {
  /** 当前温度，摄氏度，取整 */
  temperature: number;
  /** 中文描述，如「多云」 */
  text: string;
  icon: WeatherIcon;
}

export interface WeatherDay {
  /** YYYY-MM-DD，城市当地日期 */
  date: string;
  /** 最低温，取整 */
  min: number;
  /** 最高温，取整 */
  max: number;
  text: string;
  icon: WeatherIcon;
  /** 降水概率百分比，无数据为 null */
  precipitation: number | null;
}

export interface DestinationWeather {
  destinationId: number;
  /** 城市名，用于卡片标题 */
  city: string;
  now: WeatherNow;
  /** 今日预报；极端情况下可能缺失 */
  today: WeatherDay | null;
  /** 未来若干天（含今天），最多 7 天 */
  days: WeatherDay[];
  /** 预报覆盖的最后一天（含），行程超出这天时前端只展示当前天气 */
  forecastUntil: string;
  /** 数据获取时间（UTC ISO），用于「几分钟前更新」 */
  fetchedAt: string;
  /** 是否来自缓存 */
  cached: boolean;
}
