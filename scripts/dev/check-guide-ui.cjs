const path = require('node:path');
const { readFileSync } = require('node:fs');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/**
 * 攻略导入界面回归（A1–A3 / A11–A13 的界面侧）：
 * 登录 → 导入页粘贴攻略 → 解析 → 结果区（警告/条件/点位）→ 生成 → 方案页（预算四类目 + 调整面板）。
 *
 * 用法：node scripts/dev/check-guide-ui.cjs [tripId]
 */

const WEB = process.env.ZHILV_WEB ?? 'http://localhost:5173';
const API = process.env.ZHILV_API ?? 'http://127.0.0.1:3000';
const SHOTS = 'C:/Users/23019/Desktop/知旅/.logs';

async function login() {
  const response = await fetch(`${API}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: '13800001234', code: '123456', agreementVersion: '2026-11' }),
  });
  const payload = await response.json();
  if (payload.code !== 0) throw new Error(`登录失败：${payload.message}`);
  return payload.data.token;
}

(async () => {
  const token = await login();
  const guide = readFileSync(path.join(__dirname, 'sample-guide.txt'), 'utf8');
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 430, height: 900 } });

  const failed = [];
  page.on('response', (response) => {
    if (response.url().includes('/api/') && response.status() >= 400) {
      failed.push(`${response.status()} ${response.url()}`);
    }
  });

  await page.goto(`${WEB}/login`, { waitUntil: 'load' });
  await page.evaluate((value) => localStorage.setItem('zhilv.token', value), token);

  console.log('1) 打开导入页');
  await page.goto(`${WEB}/plan/import`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);

  console.log('2) 粘贴攻略并解析');
  await page.locator('textarea').fill(guide);
  await page.getByRole('button', { name: /解析攻略/ }).click();
  await page.waitForSelector('.result', { timeout: 90_000 });
  await page.waitForTimeout(400);

  const summary = await page.locator('.import-summary').innerText();
  const warnings = (await page.locator('.warn-banner').count())
    ? await page.locator('.warn-banner').innerText()
    : '（无警告）';
  const placeCount = await page.locator('.place').count();
  const names = await page.locator('.place__name').allInnerTexts();
  const statuses = await page.locator('.place__name').evaluateAll((nodes) =>
    nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim()),
  );
  await page.screenshot({ path: `${SHOTS}/guide-import.png`, fullPage: true });

  console.log('   摘要:', summary.replace(/\n/g, ' | '));
  console.log('   警告:', warnings.replace(/\n/g, ' | '));
  console.log(`   点位 ${placeCount} 个`);
  statuses.forEach((item) => console.log(`     - ${item}`));

  console.log('3) 填入必填条件并生成');
  await page.locator('input[type="date"]').first().fill('2026-12-06');
  const budgetInput = page.locator('input[inputmode="decimal"], input[type="number"]').last();
  await budgetInput.fill('2000');
  const generate = page.getByRole('button', { name: /用选中的/ });
  console.log(`   按钮文案: ${(await generate.innerText()).replace(/\s+/g, ' ')}`);
  const enabled = await generate.isEnabled();
  console.log(`   按钮可点击: ${enabled}`);
  if (!enabled) {
    await page.screenshot({ path: `${SHOTS}/guide-import-disabled.png`, fullPage: true });
    throw new Error('缺项未填齐就点击不了，检查必填校验文案');
  }
  await generate.click();
  await page.waitForURL('**/plan', { timeout: 20_000 });
  await page.waitForTimeout(800);
  const planAnchors = await page.locator('body').innerText();
  console.log(`   已跳到规划页，含带入提示: ${/已带入/.test(planAnchors)}`);
  await page.screenshot({ path: `${SHOTS}/guide-plan-draft.png`, fullPage: true });

  const tripId = process.argv[2];
  if (tripId) {
    console.log('4) 打开方案页检查预算四类目与调整面板');
    await page.goto(`${WEB}/trips/${tripId}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    const body = await page.locator('body').innerText();
    const hasBreakdown = /门票/.test(body) && /餐饮/.test(body) && /交通/.test(body);
    const hasPanel = /预算调整|应用调整/.test(body);
    const hasGuideTag = /来自攻略/.test(body);
    console.log(`   预算四类目: ${hasBreakdown} 调整面板: ${hasPanel} 来自攻略标记: ${hasGuideTag}`);
    await page.screenshot({ path: `${SHOTS}/guide-trip-budget.png`, fullPage: true });
  }

  console.log('5) 网络错误:', failed.length === 0 ? '无' : failed.join(' | '));
  await browser.close();
  console.log('\n界面回归完成');
})().catch(async (error) => {
  console.error(`\n界面回归失败：${error.message}`);
  process.exit(1);
});
