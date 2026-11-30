const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/** 量一下首页卡片与底部留白，定位「热门目的地被 tabbar 裁切」的真实原因 */
(async () => {
  const width = Number(process.argv[2] || 1848);
  const height = Number(process.argv[3] || 900);
  const token = process.argv[4] || '';
  const outFile = process.argv[5] || 'C:/Users/23019/Desktop/知旅/.logs/diag-home.png';

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width, height } });

  await page.goto('http://localhost:5173/login', { waitUntil: 'load' });
  if (token) await page.evaluate((v) => localStorage.setItem('zhilv.token', v), token);
  await page.goto('http://localhost:5173/home', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(500);

  const info = await page.evaluate(() => {
    const pageEl = document.querySelector('.zl-page');
    const city = document.querySelector('.city');
    const body = document.querySelector('.city__body');
    const grid = document.querySelector('.grid');
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const style = (el, prop) => (el ? getComputedStyle(el).getPropertyValue(prop) : null);
    return {
      viewport: { w: innerWidth, h: innerHeight },
      scrollY: Math.round(window.scrollY),
      pagePaddingBottom: style(pageEl, 'padding-bottom'),
      pageRect: rect(pageEl),
      gridRect: rect(grid),
      cityRect: rect(city),
      cityMinHeight: style(city, 'min-height'),
      cityBodyRect: rect(body),
      docScrollHeight: document.documentElement.scrollHeight,
      lastChildBottom: (() => {
        const children = Array.from(pageEl ? pageEl.children : []);
        const last = children[children.length - 1];
        const r = last ? last.getBoundingClientRect() : null;
        return r ? Math.round(r.bottom) : null;
      })(),
    };
  });

  console.log(JSON.stringify(info, null, 2));
  await page.screenshot({ path: outFile });
  console.log(`screenshot: ${outFile}`);
  await browser.close();
})();
