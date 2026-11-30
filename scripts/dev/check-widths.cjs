const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/** 量各视口下的内容栏宽度、列表列数与两侧留白 */
(async () => {
  const token = process.argv[2] || '';
  const widths = [375, 430, 768, 899, 900, 1024, 1440, 1919];

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto('http://localhost:5173/login', { waitUntil: 'load' });
  if (token) await page.evaluate((v) => localStorage.setItem('zhilv.token', v), token);

  const rows = [];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('http://localhost:5173/home', { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);

    const info = await page.evaluate(() => {
      const pageEl = document.querySelector('.zl-page');
      const r = pageEl.getBoundingClientRect();
      const cityGrid = document.querySelector('.city-grid');
      const cityCols = cityGrid
        ? getComputedStyle(cityGrid).gridTemplateColumns.split(' ').filter(Boolean).length
        : 0;
      const list = document.querySelector('.zl-list');
      const listCols = list
        ? getComputedStyle(list).gridTemplateColumns.split(' ').filter(Boolean).length
        : 0;
      const bar = document.querySelector('.van-tabbar');
      const barRect = bar ? bar.getBoundingClientRect() : null;
      return {
        contentWidth: Math.round(r.width),
        marginLeft: Math.round(r.left),
        marginRight: Math.round(window.innerWidth - r.right),
        cityCols,
        listCols,
        tabbarWidth: barRect ? Math.round(barRect.width) : 0,
      };
    });
    rows.push({ width, ...info });
  }

  console.log('视口   内容栏   左留白  右留白  目的地列  列表列  tabbar');
  for (const r of rows) {
    console.log(
      `${String(r.width).padEnd(6)} ${String(r.contentWidth).padEnd(8)} ${String(r.marginLeft).padEnd(7)} ${String(r.marginRight).padEnd(7)} ${String(r.cityCols).padEnd(9)} ${String(r.listCols).padEnd(6)} ${r.tabbarWidth}`,
    );
  }
  await browser.close();
})();
