const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/** 诊断 tabbar 在桌面宽度下的实际盒模型 */
(async () => {
  const width = Number(process.argv[2] || 1848);
  const height = Number(process.argv[3] || 900);
  const token = process.argv[4] || '';
  const outFile = process.argv[5] || 'C:/Users/23019/Desktop/知旅/.logs/diag-tabbar.png';

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width, height } });

  await page.goto('http://localhost:5173/login', { waitUntil: 'load' });
  if (token) {
    await page.evaluate((value) => localStorage.setItem('zhilv.token', value), token);
  }
  await page.goto('http://localhost:5173/trips', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  const info = await page.evaluate(() => {
    const tabbar = document.querySelector('.van-tabbar');
    const items = Array.from(document.querySelectorAll('.van-tabbar-item'));
    const body = getComputedStyle(document.body);
    const html = getComputedStyle(document.documentElement);
    const rect = tabbar ? tabbar.getBoundingClientRect() : null;
    const style = tabbar ? getComputedStyle(tabbar) : null;
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      tabbar: rect
        ? {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            position: style.position,
            left: style.left,
            right: style.right,
            bottom: style.bottom,
            transform: style.transform,
            maxWidth: style.maxWidth,
            backgroundColor: style.backgroundColor,
            backgroundImage: style.backgroundImage,
            zIndex: style.zIndex,
          }
        : null,
      itemCount: items.length,
      itemLabels: items.map((el) => el.textContent.trim()),
      itemRects: items.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), width: Math.round(r.width), visible: r.width > 0 };
      }),
      bodyBg: body.backgroundColor,
      bodyBgImage: body.backgroundImage,
      htmlBg: html.backgroundColor,
    };
  });

  console.log(JSON.stringify(info, null, 2));
  await page.screenshot({ path: outFile, fullPage: false });
  console.log(`screenshot: ${outFile}`);
  await browser.close();
})();
