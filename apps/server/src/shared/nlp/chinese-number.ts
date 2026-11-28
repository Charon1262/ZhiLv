/**
 * 中文数字与常见表达的轻量解析。
 * 只覆盖行程规划里会出现的说法（两天、三千五、2大1小、下周末），不做通用 NLP。
 */

const DIGITS: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 3 - 1, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

const UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };

/** 把「三」「十五」「三千五」「两」这类中文数字转成 number；无法识别返回 null */
export function parseChineseNumber(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text);

  // 「三千五」= 3500：末位是数字且前一位是单位时，按"缺省单位"补齐
  let total = 0;
  let current = 0;
  let lastUnit = 0;

  for (const char of text) {
    if (char in DIGITS) {
      current = DIGITS[char];
      continue;
    }
    const unit = UNITS[char];
    if (unit === undefined) return null;

    if (unit === 10000) {
      total = (total + current) * unit;
      current = 0;
      lastUnit = unit;
      continue;
    }
    if (current === 0) current = 1;
    total += current * unit;
    current = 0;
    lastUnit = unit;
  }

  if (current > 0) {
    // 「三千五」这种省略单位的口语表达
    total += lastUnit >= 100 ? current * (lastUnit / 10) : current;
  }
  return total > 0 ? total : null;
}

/** 从文本里抽第一个匹配到的数字（阿拉伯或中文） */
export function extractNumber(pattern: RegExp, text: string): number | null {
  const match = text.match(pattern);
  if (!match) return null;
  const raw = match[1] ?? match[0];
  return parseChineseNumber(raw);
}

/** 相对日期：明天 / 后天 / 下周末 / 这周末 */
export function parseRelativeDate(text: string, today = new Date()): string | null {
  const iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const monthDay = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (monthDay) {
    const year = today.getFullYear();
    const month = Number(monthDay[1]);
    const day = Number(monthDay[2]);
    const candidate = new Date(Date.UTC(year, month - 1, day));
    // 已经过去的日期顺延到明年
    if (candidate.getTime() < startOfDay(today).getTime()) {
      candidate.setUTCFullYear(year + 1);
    }
    return toIsoDate(candidate);
  }

  const offsets: Array<[RegExp, number]> = [
    [/后天/, 2],
    [/明天/, 1],
    [/今天/, 0],
  ];
  for (const [pattern, offset] of offsets) {
    if (pattern.test(text)) return toIsoDate(addDays(today, offset));
  }

  const weekend = text.match(/(这|本|下)?(个)?(周末|星期六|周六)/);
  if (weekend) {
    const nextWeek = weekend[1] === '下';
    const base = startOfDay(today);
    const weekday = base.getUTCDay();
    const daysToSaturday = (6 - weekday + 7) % 7 || 7;
    const offset = daysToSaturday + (nextWeek ? 7 : 0);
    return toIsoDate(addDays(base, offset));
  }

  return null;
}

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
}
