import type { TripDetail } from '@zhilv/contracts';

/**
 * 导出用 HTML：自包含样式，避免外部资源（离线可渲染）。
 * 版式按 A4 纵向，固定字体栈优先中文字体。
 */
export function renderTripHtml(trip: TripDetail): string {
  const days = trip.days
    .map(
      (day) => `
      <section class="day">
        <div class="day-head">
          <span class="day-index">D${day.dayIndex}</span>
          <span class="day-date">${day.date}</span>
          <span class="day-city">${escapeHtml(day.cityLabel)}</span>
          <span class="day-cost">¥${day.dayCost}</span>
        </div>
        <table class="nodes">
          <tbody>
            ${day.nodes
              .map(
                (node) => `
              <tr>
                <td class="time">${node.startTime ?? ''}<br /><span class="muted">${node.endTime ?? ''}</span></td>
                <td class="name">
                  <div class="node-name">${escapeHtml(node.name)}</div>
                  <div class="node-meta">
                    ${typeText(node.nodeType)}
                    ${node.transport && node.transport.minutes > 0 ? ` · ${node.transport.mode} ${node.transport.minutes} 分钟` : ''}
                    ${node.costAmount !== '0.00' ? ` · ¥${node.costAmount}` : ''}
                    ${node.timeConfidence === 'estimate' ? ' · 时间为估算' : ''}
                  </div>
                  ${node.reasonText ? `<div class="node-reason">${escapeHtml(node.reasonText)}</div>` : ''}
                </td>
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </section>`,
    )
    .join('');

  const report = trip.constraintReport.items
    .map(
      (item) =>
        `<li><span class="${item.satisfied ? 'ok' : 'warn'}">${item.satisfied ? '✓' : '!'}</span> ${escapeHtml(item.name)}：${escapeHtml(item.reason ?? '')}</li>`,
    )
    .join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(trip.title)}</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 32px 36px;
    font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif;
    color: #0f172a;
    font-size: 12px;
    line-height: 1.55;
  }
  h1 { font-size: 22px; margin: 0 0 6px; }
  .sub { color: #64748b; margin: 0 0 14px; }
  .summary { display: flex; gap: 18px; padding: 12px 14px; background: #f8fafc; border-radius: 8px; margin-bottom: 14px; }
  .summary div { flex: 1; }
  .summary .label { color: #94a3b8; font-size: 10px; }
  .summary .value { font-size: 14px; font-weight: 600; }
  .report { margin: 0 0 16px; padding-left: 16px; color: #475569; }
  .report li { margin: 2px 0; }
  .ok { color: #16a34a; font-weight: 700; }
  .warn { color: #d97706; font-weight: 700; }
  .day { margin-bottom: 18px; page-break-inside: avoid; }
  .day-head { display: flex; align-items: baseline; gap: 10px; border-bottom: 2px solid #0f766e; padding-bottom: 4px; margin-bottom: 6px; }
  .day-index { color: #0f766e; font-weight: 700; }
  .day-date { color: #475569; }
  .day-city { color: #94a3b8; font-size: 11px; }
  .day-cost { margin-left: auto; color: #94a3b8; font-size: 11px; }
  .nodes { width: 100%; border-collapse: collapse; }
  .nodes td { vertical-align: top; padding: 5px 0; border-bottom: 1px dashed #e2e8f0; }
  .time { width: 74px; color: #64748b; font-size: 11px; }
  .muted { color: #94a3b8; }
  .node-name { font-weight: 600; font-size: 13px; }
  .node-meta { color: #64748b; font-size: 11px; }
  .node-reason { color: #94a3b8; font-size: 10px; }
  .foot { margin-top: 20px; color: #94a3b8; font-size: 10px; text-align: center; }
</style>
</head>
<body>
  <h1>${escapeHtml(trip.title)}</h1>
  <p class="sub">${trip.startDate} ~ ${trip.endDate} · ${trip.dayCount} 天 · ${escapeHtml(trip.cities)}</p>

  <div class="summary">
    <div><div class="label">已安排</div><div class="value">¥${trip.budget.spent}</div></div>
    <div><div class="label">总预算</div><div class="value">¥${trip.budget.amount}</div></div>
    <div><div class="label">剩余</div><div class="value">¥${trip.budget.remaining}</div></div>
    <div><div class="label">出行人数</div><div class="value">${travelerCount(trip)} 人</div></div>
  </div>

  <ul class="report">${report}</ul>

  ${days}

  <p class="foot">由「知旅」生成 · 时间标注「估算」的节点建议出行前二次确认</p>
</body>
</html>`;
}

/** 出行人数来自条件快照里的 travelers，不是协作成员数 */
function travelerCount(trip: TripDetail): number {
  const travelers = trip.travelers ?? { adults: 0, children: 0, elders: 0 };
  return (travelers.adults ?? 0) + (travelers.children ?? 0) + (travelers.elders ?? 0);
}

function typeText(type: string): string {
  const map: Record<string, string> = { sight: '景点', food: '餐饮', stay: '住宿', transport: '交通' };
  return map[type] ?? type;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
