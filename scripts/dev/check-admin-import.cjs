const path = require('node:path');
const { chromium } = require(
  require.resolve('playwright-core', { paths: [path.join(__dirname, '../../apps/server')] }),
);

/** 后台批量导入交互回归：打开弹窗 → 填示例 → 预览 → 应出现行表格 */
(async () => {
  const token = process.argv[2] || '';
  const out = process.argv[3] || 'C:/Users/23019/Desktop/知旅/.logs/admin-import.png';

  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

  await page.goto('http://localhost:5174/login', { waitUntil: 'load' });
  if (token) await page.evaluate((v) => localStorage.setItem('zhilv.admin.token', v), token);
  await page.goto('http://localhost:5174/content', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  await page.getByRole('button', { name: '批量导入' }).click();
  await page.waitForTimeout(400);

  await page.getByText('填充示例').click();
  await page.waitForTimeout(200);

  await page.getByRole('button', { name: '解析预览' }).click();
  await page.waitForTimeout(1200);

  const info = await page.evaluate(() => {
    const dialog = document.querySelector('.el-dialog');
    const text = dialog?.textContent || '';
    const rows = document.querySelectorAll('.import__table .el-table__body tr');
    return {
      dialogOpen: Boolean(dialog),
      hasSummary: text.includes('可导入'),
      rowCount: rows.length,
      firstRow: rows[0]?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 60) ?? '',
      importButton: Array.from(document.querySelectorAll('.el-dialog__footer button')).map(
        (b) => (b.textContent || '').trim(),
      ),
    };
  });

  console.log(JSON.stringify(info, null, 2));
  await page.screenshot({ path: out });
  console.log(`screenshot: ${out}`);
  await browser.close();
})();
