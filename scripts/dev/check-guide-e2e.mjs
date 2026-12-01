#!/usr/bin/env node
/**
 * 攻略导入端到端回归（A1–A5 / A10–A13）。
 *
 * 用法：node scripts/dev/check-guide-e2e.mjs [--api=http://127.0.0.1:3000] [--budget=200] [--file=guide.txt]
 *
 * 覆盖：语义解析 → 确认入库 → 锚点排程 → 预算四类目 → 超支建议 → 应用调整 → 重复确认冲突。
 * 需要本地 API + worker 已启动（API 走 AUTH_TEST_CODE 测试验证码模式）。
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');

const args = new Map(
  process.argv
    .slice(2)
    .filter((item) => item.startsWith('--'))
    .map((item) => {
      const [key, value] = item.replace(/^--/, '').split('=');
      return [key, value ?? 'true'];
    }),
);

const API = args.get('api') ?? 'http://127.0.0.1:3000';
const BUDGET = args.get('budget') ?? '200.00';
const GUIDE_FILE = args.get('file') ?? join(repoRoot, 'scripts', 'dev', 'sample-guide.txt');

const PHONE = '13800001234';
const CODE = '123456';
const AGREEMENT_VERSION = '2026-11';

async function call(method, path, { token, body } = {}) {
  const response = await fetch(`${API}/api/v1${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

function ok(payload) {
  return payload.code === 0;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
  console.log(`  ✓ ${message}`);
}

function money(value) {
  return `¥${Number(value ?? 0).toFixed(2)}`;
}

async function waitTask(token, taskId) {
  for (let i = 0; i < 60; i += 1) {
    await new Promise((done) => setTimeout(done, 800));
    const { payload } = await call('GET', `/tasks/${taskId}`, { token });
    if (payload.data?.status === 'succeeded') return payload.data.result.tripId;
    if (payload.data?.status === 'failed') {
      throw new Error(`生成任务失败：${payload.data.error?.message ?? '未知原因'}`);
    }
  }
  throw new Error('生成任务超时');
}

async function main() {
  const text = readFileSync(GUIDE_FILE, 'utf8');

  console.log('1) 登录');
  const login = await call('POST', '/auth/login', {
    body: { phone: PHONE, code: CODE, agreementVersion: AGREEMENT_VERSION },
  });
  assert(ok(login.payload), '测试账号登录成功');
  const token = login.payload.data.token;

  console.log('2) 解析攻略');
  const parsed = await call('POST', '/guide-imports', { token, body: { text, sourceType: 'text' } });
  assert(ok(parsed.payload), `解析成功（${parsed.payload.data?.counts?.total ?? 0} 个点位）`);
  const result = parsed.payload.data;
  const placeNames = result.places.map((place) => place.name);

  assert(placeNames.length > 0, '至少识别出 1 个点位');
  assert(
    result.places.every((place) => place.evidence && place.evidence.length > 0),
    '每个点位都有原文证据（不存原文，只留片段）',
  );
  assert(
    result.dayCountGuess.value !== null,
    `天数有值：${result.dayCountGuess.value}（来源 ${result.dayCountGuess.source}）`,
  );
  console.log(`     城市：${result.cities.map((city) => `${city.name}${city.opened ? '' : '(未开通)'}`).join('、')}`);
  console.log(`     点位：${result.places.map((place) => `[${place.status}]${place.name}`).join(' ')}`);

  console.log('3) 确认并入库');
  const keys = result.places.filter((place) => place.cityOpened).map((place) => place.key);
  const conditionInput = {
    keys,
    startDate: '2026-12-06',
    dayCount: Math.max(result.dayCountGuess.value ?? 1, result.cities.filter((c) => c.opened).length),
    travelers: { adults: 2, children: 0, elders: 0 },
    budgetAmount: BUDGET,
  };
  const confirmed = await call('POST', `/guide-imports/${result.id}/confirm`, { token, body: conditionInput });
  assert(ok(confirmed.payload), '确认成功');
  const condition = confirmed.payload.data.condition;
  const verifiedCount = confirmed.payload.data.accepted.filter((item) => item.verified).length;
  console.log(`     采纳 ${confirmed.payload.data.accepted.length} 个（其中已核验 ${verifiedCount} 个），必须点位 ${condition.mustVisit.length} 个，锚点 ${condition.anchorPlaces.length} 个`);
  assert(condition.guideImportId === result.id, '条件对象带回导入记录 id（用于回填行程）');

  console.log('4) 生成行程');
  const generated = await call('POST', '/trips/generate', { token, body: { source: 'import', condition } });
  assert(ok(generated.payload), '生成任务已入队');
  const tripId = await waitTask(token, generated.payload.data.taskId);
  console.log(`     tripId=${tripId}`);

  const detail = await call('GET', `/trips/${tripId}`, { token });
  const trip = detail.payload.data;
  const nodes = trip.days.flatMap((day) => day.nodes);
  const guideNodes = nodes.filter((node) => node.sourceType === 'guide');
  console.log(`     预算 ${money(trip.budget.spent)} / ${money(trip.budget.amount)}（门票 ${money(trip.budget.breakdown.sight)} 餐饮 ${money(trip.budget.breakdown.food)} 住宿 ${money(trip.budget.breakdown.stay)} 交通 ${money(trip.budget.breakdown.transport)}）`);
  for (const node of nodes) {
    const flag = node.isPendingInfo ? ' · 未核实' : '';
    console.log(`     ${node.startTime} [${node.nodeType}] ${node.name} ${money(node.costAmount)} 交通${money(node.transportCost)} ${node.sourceType}${flag}`);
  }

  assert(guideNodes.length > 0, `攻略锚点进入了时间轴（${guideNodes.length} 个）`);
  assert(
    nodes.some((node) => node.isPendingInfo),
    '未核验点位以「未核实」占位节点排入',
  );
  const breakdownSum =
    Number(trip.budget.breakdown.sight) +
    Number(trip.budget.breakdown.food) +
    Number(trip.budget.breakdown.stay) +
    Number(trip.budget.breakdown.transport);
  assert(
    Math.abs(breakdownSum - Number(trip.budget.spent)) < 0.02,
    '四类目之和等于总花费',
  );
  const anchorReport = trip.constraintReport.items.find((item) => item.name === '攻略点位排入情况');
  assert(Boolean(anchorReport), `约束报告含「攻略点位排入情况」：${anchorReport?.gap ?? '全部排入'}`);

  console.log('5) 超支校验与调整建议');
  const validation = await call('POST', `/trips/${tripId}/validate`, { token, body: {} });
  const validationData = validation.payload.data;
  assert(validationData.budget.breakdown !== undefined, '校验结果带预算四类目');
  if (!validationData.budget.over) {
    console.log('     （本次未超支，跳过建议应用）');
    return reportSkipped();
  }
  assert((validationData.budgetOptions ?? []).length > 0, `超支 ${money(validationData.budget.overAmount)} 并给出 ${validationData.budgetOptions.length} 条建议`);
  for (const option of validationData.budgetOptions) {
    console.log(`     - ${option.type} ${option.title} 省${money(option.savingAmount)}${option.isAnchor ? '（攻略点位）' : ''}${option.affectsOtherDays ? '（影响其他天）' : ''}`);
  }

  console.log('6) 应用调整');
  const pick = (validationData.recommendedOptionIds ?? []).slice(0, 2);
  const actionIds = pick.length > 0 ? pick : [validationData.budgetOptions[0].id];
  const adjusted = await call('POST', `/trips/${tripId}/budget-adjust`, { token, body: { actionIds } });
  assert(ok(adjusted.payload), `调整成功：应用 ${adjusted.payload.data.applied.length} 项，跳过 ${adjusted.payload.data.skipped.length} 项，节省 ${money(adjusted.payload.data.saving)}`);
  const after = await call('GET', `/trips/${tripId}`, { token });
  assert(
    Number(after.payload.data.budget.spent) <= Number(trip.budget.spent),
    `调整后花费下降：${money(trip.budget.spent)} → ${money(after.payload.data.budget.spent)}`,
  );

  console.log('7) 重复确认应被拒绝');
  const again = await call('POST', `/guide-imports/${result.id}/confirm`, { token, body: conditionInput });
  assert(
    again.payload.code === 10005,
    `同一份导入再次确认被拒（code=${again.payload.code}）`,
  );

  console.log('\n攻略导入端到端回归 通过');
}

function reportSkipped() {
  console.log('\n攻略导入端到端回归 通过（未覆盖超支分支，可用 --budget=200 复跑）');
}

main().catch((error) => {
  console.error(`\n回归失败：${error.message}`);
  process.exit(1);
});
