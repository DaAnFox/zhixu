/**
 * 浮动格式工具栏回归测试（运行前提：frontend dev server 已启动在 5173）
 * 覆盖：
 *   R6 选中文字 → 浮动条显示在选区上方
 *   R7 点击加粗 → 选区文字变粗且编辑器未失焦
 *   R8 滚动 → 浮动条跟随选区重定位且仍可见
 *   R9 设置关闭 → 选中文字不显示浮动条
 *   R10 选择颜色后 → 选区保留、浮动条仍在、颜色生效
 *   R11 含行内代码选区 → 点击不污染文档、选区保留、提示出现、浮动条仍在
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

  // ── R10: 选择颜色后选区保留、浮动条仍在、颜色生效 ──
  await openVue3Doc(page);
  await selectFirstLine(page);
  await page.locator('.float-toolbar [data-action="color"]').first().click();
  await page.waitForTimeout(300);
  const pick = page.locator('.float-toolbar .ft-picker .ft-picker-item');
  if (await pick.count() > 0) {
    await pick.nth(1).click(); // 红
    await page.waitForTimeout(500);
  }
  const r10 = await page.evaluate(() => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    return {
      selLen: sel ? sel.toString().length : -1,
      color: el ? getComputedStyle(el).color : 'none'
    };
  });
  check('R10 选色后选区保留', r10.selLen > 0, `selLen=${r10.selLen}`);
  check('R10 选色后浮动条仍在', (await page.locator('.float-toolbar').count()) > 0);
  check('R10 颜色生效', r10.color === 'rgb(229, 77, 66)', `color=${r10.color}`);

  // ── R11: 含行内代码选区 → 点击不污染文档、选区保留、提示出现 ──
  const codeDocHtml = '<div class="lake-content" typography="traditional"><p class="ne-p"><span class="ne-text">测试普通文字开头</span><code class="ne-code"><span class="ne-text">inline-code</span></code><span class="ne-text">测试末尾文字结尾</span></p></div>';
  await page.evaluate((html) => {
    const raw = localStorage.getItem('zhixu-mock-data');
    const s = JSON.parse(raw);
    s.documents.push({
      id: 'doc-code-r11', categoryId: 'cat-frontend', title: '代码文档R11',
      content: html, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    });
    localStorage.setItem('zhixu-mock-data', JSON.stringify(s));
  }, codeDocHtml);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
  await openDocByTitle(page, '代码文档R11');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);

  // JS 选区：跨行内代码选中整段
  const selOk = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine');
    if (!engine) return false;
    const walker = document.createTreeWalker(engine, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let node;
    while ((node = walker.nextNode())) {
      const t = node.textContent || '';
      if (t.includes('测试普通文字开头')) nodes.push(node);
      if (t.includes('测试末尾文字结尾')) nodes.push(node);
    }
    if (nodes.length < 2) return false;
    const range = document.createRange();
    range.setStart(nodes[0], 0);
    range.setEnd(nodes[nodes.length - 1], nodes[nodes.length - 1].textContent.length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return range.toString().length > 0;
  });
  await page.waitForTimeout(400);
  check('R11 含代码选区建立成功', !!selOk);

  const docBefore = await page.evaluate(() => {
    const ed = document.querySelector('.ne-editor')?.editor;
    return ed && typeof ed.getDocument === 'function' ? JSON.stringify(ed.getDocument()) : '';
  });
  const tb11 = await page.locator('.float-toolbar').boundingBox();
  if (tb11) {
    await page.locator('.float-toolbar [data-action="bold"]').first().click();
    await page.waitForTimeout(500);
  }
  const r11 = await page.evaluate(() => {
    const ed = document.querySelector('.ne-editor')?.editor;
    const sel = window.getSelection();
    return {
      doc: ed && typeof ed.getDocument === 'function' ? JSON.stringify(ed.getDocument()) : '',
      selLen: sel && sel.rangeCount ? sel.toString().length : -1
    };
  });
  check('R11 含代码选区点击不污染文档', r11.doc === docBefore, r11.doc === docBefore ? '' : 'document changed');
  check('R11 含代码选区点击后选区保留', r11.selLen > 0, `selLen=${r11.selLen}`);
  check('R11 提示出现', (await page.locator('.float-toolbar .ft-hint').count()) > 0);
  check('R11 浮动条仍在', (await page.locator('.float-toolbar').count()) > 0);

  await browser.close();
  console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
