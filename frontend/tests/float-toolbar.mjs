/**
 * 浮动格式工具栏回归测试（运行前提：frontend dev server 已启动在 5173）
 * 覆盖：
 *   R6 选中文字 → 浮动条显示在选区上方
 *   R7 点击加粗 → 选区文字变粗且编辑器未失焦
 *   R8 滚动 → 浮动条跟随选区重定位且仍可见
 *   R9 设置关闭 → 选中文字不显示浮动条
 */
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:5173/#/knowledge';
let frontendExpanded = false;

async function openDocByTitle(page, titlePart) {
  const subCats = page.locator('.tree-item.cat-item.level-2');
  const n = await subCats.count();
  for (let j = 0; j < n; j++) {
    const label = (await subCats.nth(j).locator('.tree-label').textContent()) || '';
    if (label === '前端') {
      if (!frontendExpanded) {
        await subCats.nth(j).click();
        await page.waitForTimeout(200);
        frontendExpanded = true;
      }
      const docs = page.locator('.tree-item.doc-item');
      const m = await docs.count();
      for (let k = 0; k < m; k++) {
        const title = (await docs.nth(k).locator('.tree-label').textContent()) || '';
        if (title.includes(titlePart)) {
          await docs.nth(k).click();
          return title;
        }
      }
    }
  }
  return null;
}

async function reset(page) {
  await page.evaluate(() => {
    localStorage.removeItem('zhixu-mock-data');
    localStorage.removeItem('zhixu-settings-data');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
}

/** 打开 Vue 3 文档并等待编辑器就绪 */
async function openVue3Doc(page) {
  await reset(page);
  await openDocByTitle(page, 'Vue 3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);
}

/** 在第一个有文字的正文段落中：点击 → End → Shift+Home 整行选中 */
async function selectFirstLine(page) {
  const p = page.locator('.ne-engine ne-p').first();
  const box = await p.boundingBox();
  await page.mouse.click(box.x + 80, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await page.keyboard.press('End');
  await page.keyboard.down('Shift');
  await page.keyboard.press('Home');
  await page.keyboard.up('Shift');
  await page.waitForTimeout(400);
}

async function selRect(page) {
  return page.evaluate(() => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, bottom: r.bottom, text: sel.toString() };
  });
}

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '✅' : '❌'} ${name} ${detail}`);
  if (!ok) failures++;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(BASE, { waitUntil: 'networkidle' });

  // ── R6: 选中文字 → 浮动条显示在选区上方 ──
  await openVue3Doc(page);
  await selectFirstLine(page);
  const tb6 = await page.locator('.float-toolbar').boundingBox();
  const sr6 = await selRect(page);
  check('R6 选中文字后浮动条可见', !!tb6 && !!sr6, sr6 ? `text="${sr6.text.slice(0, 12)}"` : 'no-selection');
  check('R6 浮动条位于选区上方', !!tb6 && !!sr6 && tb6.y + tb6.height <= sr6.top + 2, tb6 ? `tb.bottom=${(tb6.y + tb6.height).toFixed(0)} sel.top=${sr6?.top.toFixed(0)}` : '');

  // ── R7: 点击加粗 → 字重变粗且编辑器未失焦 ──
  await page.locator('.float-toolbar [data-action="bold"]').first().click();
  await page.waitForTimeout(500);
  const r7 = await page.evaluate(() => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    const weight = el ? getComputedStyle(el).fontWeight : '';
    const focusedInEngine = !!document.querySelector('.ne-engine')?.contains(document.activeElement);
    return { weight, focusedInEngine };
  });
  check('R7 加粗后选区字重为 bold', r7.weight === 'bold' || r7.weight === '700', `weight=${r7.weight}`);
  check('R7 点击后编辑器仍聚焦', r7.focusedInEngine, JSON.stringify(r7));

  // ── R8: 滚动 → 浮动条跟随选区 ──
  const before = await page.locator('.float-toolbar').boundingBox();
  const srBefore = await selRect(page);
  const engineBox = await page.locator('.ne-engine').boundingBox();
  await page.mouse.move(engineBox.x + engineBox.width / 2, engineBox.y + engineBox.height / 2);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(500);
  const after = await page.locator('.float-toolbar').boundingBox();
  const srAfter = await selRect(page);
  check('R8 滚动后浮动条仍可见', !!after && !!srAfter);
  check('R8 浮动条跟随选区移动', !!after && !!srAfter && srAfter.top < srBefore.top - 50 && after.y < before.y && after.y + after.height <= srAfter.top + 30,
    `sel.top ${srBefore?.top.toFixed(0)}→${srAfter?.top.toFixed(0)} tb.y ${before?.y.toFixed(0)}→${after?.y.toFixed(0)}`);

  // ── R9: 设置关闭 → 不显示浮动条 ──
  await page.evaluate(() => {
    localStorage.setItem('zhixu-settings-data', JSON.stringify({ 'knowledge.floatToolbar': 'false' }));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
  await openDocByTitle(page, 'Vue 3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);
  await selectFirstLine(page);
  const count9 = await page.locator('.float-toolbar').count();
  check('R9 关闭设置后选中文字不显示浮动条', count9 === 0, `count=${count9}`);

  await browser.close();
  console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
