const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/**
 * 宽屏适配回归检查：
 * 1) 页面是否出现横向溢出（内容超出视口）
 * 2) 内容是否超出 .zl-page 的右边界（被裁切）
 * 3) tabbar 是否居中且 4 个 tab 全部可见
 */
(async () => {
  const token = process.argv[2] || '';
  const widths = [430, 768, 1200];
  const routes = [
    '/home',
    '/plan',
    '/plan/chat',
    '/plan/import',
    '/trips',
    '/trips/34',
    '/destinations/1',
    '/favorites',
    '/profile',
    '/preferences',
  ];

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const report = [];

  for (const width of widths) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto('http://localhost:5173/login', { waitUntil: 'load' });
    if (token) await page.evaluate((v) => localStorage.setItem('zhilv.token', v), token);

    for (const route of routes) {
      await page.goto(`http://localhost:5173${route}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(400);

      const issues = await page.evaluate(() => {
        /** 祖先链上有 overflow 裁剪，说明这块内容本来就不该完整显示 */
        const isClipped = (el) => {
          let node = el.parentElement;
          while (node && node !== document.body) {
            const style = getComputedStyle(node);
            if (style.overflowX !== 'visible' || style.overflowY !== 'visible') return true;
            node = node.parentElement;
          }
          return false;
        };

        const found = [];
        const pageEl = document.querySelector('.zl-page');
        const pageRect = pageEl ? pageEl.getBoundingClientRect() : null;

        // 横向溢出
        if (document.documentElement.scrollWidth > window.innerWidth + 1) {
          found.push(`横向溢出 ${document.documentElement.scrollWidth}px > ${window.innerWidth}px`);
        }

        // 元素超出页面容器右边界
        if (pageRect) {
          const all = pageEl.querySelectorAll('*');
          for (const el of all) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.right > pageRect.right + 1) {
              // 被祖先 overflow 裁掉的元素（例如 SwipeCell 的左滑按钮）本来就放在屏幕外，
              // 不算布局溢出；只看真正露在外面的元素
              if (isClipped(el)) continue;
              const label = `${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ')[0]}`;
              found.push(`超出右边界 ${Math.round(r.right - pageRect.right)}px: ${label}`);
              if (found.length > 4) break;
            }
          }
        }

        // tabbar
        const bar = document.querySelector('.van-tabbar');
        if (bar) {
          const r = bar.getBoundingClientRect();
          const centered = Math.abs(r.x + r.width / 2 - window.innerWidth / 2) < 2;
          if (!centered) found.push(`tabbar 未居中 x=${Math.round(r.x)} w=${Math.round(r.width)}`);
          const items = Array.from(document.querySelectorAll('.van-tabbar-item'));
          const offscreen = items.filter((el) => {
            const ir = el.getBoundingClientRect();
            return ir.left < -1 || ir.right > window.innerWidth + 1;
          });
          if (offscreen.length > 0) found.push(`${offscreen.length} 个 tab 在屏幕外`);
        } else {
          found.push('tabbar 缺失');
        }

        return found;
      });

      report.push({ width, route, issues });
      if (issues.length > 0) {
        console.log(`[${width}] ${route}`);
        for (const i of issues) console.log(`   - ${i}`);
      }
    }
    await page.close();
  }

  const bad = report.filter((r) => r.issues.length > 0);
  console.log(`\n检查 ${report.length} 个组合，问题 ${bad.length} 个`);
  if (bad.length === 0) console.log('全部通过');
  await browser.close();
})();
