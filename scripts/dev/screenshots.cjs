/**
 * README 截图脚本：用系统 Edge 无头模式拍真实页面，输出到 docs/images/。
 *
 * 前置：本地 dev 已启动（scripts\dev.ps1），数据库里有演示数据。
 * 运行：node scripts/dev/screenshots.cjs
 *
 * 说明：
 *  - 用 playwright-core + 系统 Edge（channel: 'msedge'），不额外下载浏览器；
 *  - 需要「介绍审核」抽屉里有待审草稿才有内容，可先用「AI 补全介绍」生成一批；
 *  - 固定底部操作栏会压住整页截图，截图前临时隐藏。
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');

// playwright-core 是 apps/server 的 devDependency，从脚本目录解析不到，这里显式借用
const requireFromServer = createRequire(path.join(__dirname, '../../apps/server/package.json'));
const { chromium } = requireFromServer('playwright-core');

const API = 'http://localhost:3000/api';
const WEB = 'http://localhost:5173';
const ADMIN = 'http://localhost:5174';
const OUT = path.join(__dirname, '../../docs/images');

async function token(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (json.code !== 0) throw new Error(`登录失败 ${url}: ${JSON.stringify(json)}`);
  return json.data.token;
}

async function shoot(browser, options) {
  const { name, url, tokenKey, tokenValue, viewport, deviceScaleFactor, fullPage, after, hide } = options;
  const context = await browser.newContext({ viewport, deviceScaleFactor, locale: 'zh-CN' });
  if (tokenKey) {
    await context.addInitScript(({ key, value }) => window.localStorage.setItem(key, value), {
      key: tokenKey,
      value: tokenValue,
    });
  }
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);
  // 固定定位的底部操作栏在整页截图里会压住内容，截图前临时隐藏
  if (hide) await page.addStyleTag({ content: `${hide} { display: none !important; }` });
  if (after) await after(page);
  await page.screenshot({ path: path.join(OUT, name), fullPage: Boolean(fullPage) });
  console.log(`saved ${name}`);
  await context.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const adminToken = await token(`${API}/admin/v1/auth/login`, {
    username: 'admin',
    password: 'admin12345',
  });
  const userToken = await token(`${API}/v1/auth/login`, {
    phone: '13600002002',
    code: '123456',
    agreementVersion: '2026-11',
  });

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const mobile = { width: 390, height: 844 };
  const desktop = { width: 1440, height: 900 };
  const mobileShot = {
    tokenKey: 'zhilv.token',
    tokenValue: userToken,
    viewport: mobile,
    deviceScaleFactor: 2,
  };
  const adminShot = {
    tokenKey: 'zhilv.admin.token',
    tokenValue: adminToken,
    viewport: desktop,
    deviceScaleFactor: 1,
  };

  await shoot(browser, { ...mobileShot, name: 'c-home.png', url: `${WEB}/home` });

  await shoot(browser, {
    ...mobileShot,
    name: 'c-trip-detail.png',
    url: `${WEB}/trips/37`,
    hide: '.van-tabbar',
  });

  await shoot(browser, {
    ...mobileShot,
    name: 'c-poi-detail.png',
    url: `${WEB}/pois/74`,
    fullPage: true,
    hide: '.cta-bar, .van-tabbar',
  });

  await shoot(browser, { ...adminShot, name: 'admin-content.png', url: `${ADMIN}/content` });

  await shoot(browser, {
    ...adminShot,
    name: 'admin-intro-review.png',
    url: `${ADMIN}/content`,
    after: async (page) => {
      await page.getByRole('button', { name: '介绍审核' }).first().click();
      await page.waitForTimeout(1500);
    },
  });

  await shoot(browser, { ...adminShot, name: 'admin-links.png', url: `${ADMIN}/links` });

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
