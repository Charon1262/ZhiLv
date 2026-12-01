const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/**
 * 方案页预算调整面板回归（A11–A15）。
 * 用超低预算造一份必然超支的行程，然后检查：四类目、超支提示、建议面板、应用调整后数字刷新。
 *
 * 用法：node scripts/dev/check-budget-panel.cjs
 */

const WEB = 'http://localhost:5173';
const API = 'http://127.0.0.1:3000';
const SHOTS = 'C:/Users/23019/Desktop/知旅/.logs';

async function call(method, endpoint, { token, body } = {}) {
  const response = await fetch(`${API}/api/v1${endpoint}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return response.json();
}

async function waitTask(token, taskId) {
  for (let i = 0; i < 60; i += 1) {
    await new Promise((done) => setTimeout(done, 800));
    const payload = await call('GET', `/tasks/${taskId}`, { token });
    if (payload.data?.status === 'succeeded') return payload.data.result.tripId;
    if (payload.data?.status === 'failed') throw new Error(payload.data.error?.message ?? '生成失败');
  }
  throw new Error('生成超时');
}

(async () => {
  // 预算压到 100，保证 2 天行程必然超支（默认参数可在命令行覆盖）
  const budget = process.argv[2] ?? '100.00';
  const login = await call('POST', '/auth/login', {
    body: { phone: '13800001234', code: '123456', agreementVersion: '2026-11' },
  });
  const token = login.data.token;

  // 造一份超支行程：直接用上海 2 天 + 极低预算
  const generated = await call('POST', '/trips/generate', {
    token,
    body: {
      source: 'form',
      condition: {
        destinations: ['上海'],
        startDate: '2026-12-12',
        dayCount: 2,
        travelers: { adults: 2, children: 0, elders: 0 },
        budgetAmount: budget,
        prefs: { crowd: [], interest: [], pace: [], budget: [] },
      },
    },
  });
  if (generated.code !== 0) throw new Error(`生成失败：${generated.message}`);
  const tripId = await waitTask(token, generated.data.taskId);
  const detail = await call('GET', `/trips/${tripId}`, { token });
  console.log(`行程 ${tripId}: 花费 ¥${detail.data.budget.spent} / 预算 ¥${detail.data.budget.amount}`);

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 430, height: 900 } });
  await page.goto(`${WEB}/login`, { waitUntil: 'load' });
  await page.evaluate((value) => localStorage.setItem('zhilv.token', value), token);
  await page.goto(`${WEB}/trips/${tripId}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  const body = await page.locator('body').innerText();
  const hasBreakdown = ['门票', '餐饮', '住宿', '交通'].every((label) => body.includes(label));
  const panelVisible = /预算调整/.test(body) && /应用调整/.test(body);
  console.log(`预算四类目: ${hasBreakdown}`);
  console.log(`调整面板: ${panelVisible}`);
  if (!panelVisible) {
    await page.screenshot({ path: `${SHOTS}/budget-panel-missing.png`, fullPage: true });
    throw new Error('超支却没有出现预算调整面板');
  }

  const options = await page.locator('.adjust-row').count();
  console.log(`建议条目: ${options}`);
  const preselected = await page
    .locator('.adjust-row .van-checkbox')
    .evaluateAll((nodes) => nodes.filter((node) => node.getAttribute('aria-checked') === 'true').length);
  console.log(`默认勾选: ${preselected}`);
  console.log(`应用前花费: ¥${detail.data.budget.spent}`);
  await page.screenshot({ path: `${SHOTS}/budget-panel.png`, fullPage: true });

  const applyButton = page.getByRole('button', { name: /应用调整/ });
  const applyText = (await applyButton.innerText()).replace(/\s+/g, ' ');
  console.log(`应用按钮: ${applyText}`);
  await applyButton.click();
  const toast = await page
    .locator('.van-toast')
    .first()
    .innerText({ timeout: 1500 })
    .catch(() => '');
  console.log(`提示文案: ${toast.replace(/\s+/g, ' ')}`);
  await page.waitForTimeout(2000);

  const refreshed = await call('GET', `/trips/${tripId}`, { token });
  const spentAfter = Number(refreshed.data.budget.spent);
  console.log(`应用后花费: ¥${spentAfter.toFixed(2)}`);
  if (!(spentAfter < Number(detail.data.budget.spent))) {
    await page.screenshot({ path: `${SHOTS}/budget-panel-not-applied.png`, fullPage: true });
    throw new Error('点击应用后花费没有下降');
  }
  const bodyAfter = await page.locator('body').innerText();
  console.log(`页面仍显示调整面板: ${/预算调整/.test(bodyAfter)}`);
  await page.screenshot({ path: `${SHOTS}/budget-panel-applied.png`, fullPage: true });

  await browser.close();
  console.log('\n预算调整面板回归完成');
})().catch((error) => {
  console.error(`\n预算面板回归失败：${error.message}`);
  process.exit(1);
});
