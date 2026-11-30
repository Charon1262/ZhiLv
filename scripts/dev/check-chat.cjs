const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/**
 * 对话页交互回归：输入一句话 → 点发送 → 应出现用户气泡与助手回复。
 * 改过输入区结构，必须验证发送按钮仍绑定正确。
 */
(async () => {
  const token = process.argv[2] || '';
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 430, height: 900 } });

  await page.goto('http://localhost:5173/login', { waitUntil: 'load' });
  if (token) await page.evaluate((v) => localStorage.setItem('zhilv.token', v), token);
  await page.goto('http://localhost:5173/plan/chat', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  const before = await page.locator('.bubble').count();

  await page.locator('.chat-bar input').fill('下周末带娃去上海玩两天，预算三千');
  await page.locator('.chat-bar button').click();
  await page.waitForTimeout(4000);

  const after = await page.locator('.bubble').count();
  const meBubbles = await page.locator('.msg--me').count();
  const lastText = (await page.locator('.bubble').last().textContent()) ?? '';

  console.log(JSON.stringify({ before, after, meBubbles, lastText: lastText.slice(0, 80) }, null, 2));
  console.log(after > before && meBubbles > 0 ? '对话交互 通过' : '对话交互 失败');

  await page.screenshot({ path: 'C:/Users/23019/Desktop/知旅/.logs/chat-interact.png' });
  await browser.close();
})();
