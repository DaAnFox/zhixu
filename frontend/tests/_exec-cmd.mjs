/**
 * 验证 execCommand(name) 能否触发引擎快捷键对应功能
 */
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:5173';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(BASE + '/#/knowledge', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const subCats = page.locator('.tree-item.cat-item.level-2');
  const n = await subCats.count();
  for (let j = 0; j < n; j++) {
    const label = (await subCats.nth(j).locator('.tree-label').textContent()) || '';
    if (label === '前端') {
      await subCats.nth(j).click();
      await page.waitForTimeout(200);
      break;
    }
  }
  const docs = page.locator('.tree-item.doc-item');
  const m = await docs.count();
  for (let k = 0; k < m; k++) {
    const title = (await docs.nth(k).locator('.tree-label').textContent()) || '';
    if (title.includes('Vue 3')) { await docs.nth(k).click(); break; }
  }
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);

  const result = await page.evaluate(() => {
    const editor = document.querySelector('.ne-editor')?.editor;
    if (!editor || typeof editor.execCommand !== 'function') return 'no-editor';
    const names = ['bold', 'italic', 'underline', 'color', 'bgColor', 'insertSlash', 'fontsizeIncrease', 'openSearchPanel', 'undo', 'save'];
    const out = {};
    for (const name of names) {
      try {
        const r = editor.execCommand(name, ...(name === 'color' ? ['#E54D42'] : name === 'bgColor' ? ['#FFFBE6'] : []));
        out[name] = { ok: true, ret: r };
      } catch (e) {
        out[name] = { ok: false, err: e.message };
      }
    }
    return out;
  });
  console.log(JSON.stringify(result, null, 1));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
