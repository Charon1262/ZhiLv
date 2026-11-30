const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/**
 * 个人信息弹层回归：点头像入口 → 弹层里应有「头像 / 昵称 / 换绑手机号」三项。
 * 仅验证界面结构，不实际选文件（浏览器文件选择需要真实交互）。
 */
(async () => {
  const token = process.argv[2] || '';
  const out = process.argv[3] || 'C:/Users/23019/Desktop/知旅/.logs/profile-edit.png';

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 430, height: 900 } });

  await page.goto('http://localhost:5173/login', { waitUntil: 'load' });
  if (token) await page.evaluate((v) => localStorage.setItem('zhilv.token', v), token);
  await page.goto('http://localhost:5173/profile', { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);

  // 点头像卡片上的「个人信息」
  await page.getByText('个人信息').first().click();
  await page.waitForTimeout(600);

  const info = await page.evaluate(() => {
    const sheet = document.querySelector('.van-popup');
    if (!sheet) return { open: false };
    const text = sheet.textContent || '';
    return {
      open: true,
      hasAvatar: text.includes('头像'),
      hasNickname: text.includes('昵称'),
      hasRebind: text.includes('换绑手机号'),
      hasUploadBtn: Array.from(sheet.querySelectorAll('button')).some((b) =>
        (b.textContent || '').includes('选择图片'),
      ),
      hasFileInput: Boolean(document.querySelector('input[type="file"]')),
      title: (sheet.querySelector('.sheet__title')?.textContent || '').trim(),
    };
  });

  console.log(JSON.stringify(info, null, 2));
  await page.screenshot({ path: out });
  console.log(`screenshot: ${out}`);
  await browser.close();
})();
