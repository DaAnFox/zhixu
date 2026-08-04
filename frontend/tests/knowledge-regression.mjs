/**
 * 知识模块编辑器回归测试（运行前提：frontend dev server 已启动在 5173）
 * 覆盖：
 *   R1 已保存内容不被切换清空（bug2）
 *   R2 快速切换不串号、不产生重复 tab（bug3）
 *   R3 空段落输入 "/" 弹出 slash 面板（方案 B 基线）
 *   R4 切 tab 后编辑器自动聚焦（insert-card 按钮 enabled）
 *   R6 列表末尾空列表项中输入 / → 自动转段落并弹出 slash 面板
 *   R7 滚动到文档下方输入 / → slash 弹窗紧贴 / 符号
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

async function mockDoc(page, id) {
  return page.evaluate((docId) => {
    const raw = localStorage.getItem('zhixu-mock-data');
    if (!raw) return null;
    const s = JSON.parse(raw);
    const d = s.documents.find(x => x.id === docId);
    return d ? { title: d.title, len: d.content.length, head: d.content.substring(0, 40) } : null;
  }, id);
}

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '✅' : '❌'} ${name} ${detail}`);
  if (!ok) failures++;
}

/**
 * 模拟真实后端 IPC 延迟：包装 GetKnowledgeDocument。
 * bug2/bug3 的竞态依赖"文档内容异步加载"的延迟窗口，
 * 无延迟 mock 下无法暴露问题（loadDocContent 会在防抖 watch 前完成）。
 * reload 后 window.go 会重新注入，需在每次 reset 后重新调用。
 */
async function injectLoadDelay(page, ms = 150) {
  await page.evaluate((delay) => {
    const app = window.go?.main?.App;
    if (!app || !app.GetKnowledgeDocument || app.__loadDelayed) return;
    const orig = app.GetKnowledgeDocument.bind(app);
    app.GetKnowledgeDocument = (id) =>
      new Promise((resolve) => setTimeout(() => orig(id).then(resolve), delay));
    app.__loadDelayed = true;
  }, ms);
}

async function reset(page) {
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
  await injectLoadDelay(page);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(BASE, { waitUntil: 'networkidle' });

  // ── R1: 已保存内容不被切换清空 ──
  await reset(page);
  await openDocByTitle(page, 'Vue 3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);
  const p = page.locator('.ne-engine ne-p').first();
  const box = await p.boundingBox();
  await page.mouse.click(box.x + box.width - 5, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await page.keyboard.press('End');
  await page.keyboard.type('【回归标记R1】', { delay: 15 });
  await page.waitForTimeout(600);
  await openDocByTitle(page, 'Tiptap');
  await page.waitForTimeout(200);
  await openDocByTitle(page, 'Vue 3');
  await page.waitForTimeout(3500);
  const r1 = await mockDoc(page, 'doc-vue3');
  const r1b = await mockDoc(page, 'doc-tiptap');
  check('R1 编辑过的文档内容保留', r1 && r1.len > 0 && r1.head.includes('lake-content'), `vue3 len=${r1?.len}`);
  check('R1 切换目标文档内容未被清空', r1b && r1b.len > 0, `tiptap len=${r1b?.len}`);

  // ── R2: 快速切换不串号、无重复 tab ──
  await reset(page);
  await openDocByTitle(page, 'Vue 3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2000);
  await openDocByTitle(page, 'Tiptap');
  await page.waitForTimeout(1500);
  const tabsDiag = await page.evaluate(() => Array.from(document.querySelectorAll('.tab')).map(t => t.querySelector('.tab-title')?.textContent));
  console.log('R2 前置 tabs:', JSON.stringify(tabsDiag));
  // 极速连续树点击：同一宏任务内同步派发两个 click，制造并发 selectDocument
  const treeDiag = await page.evaluate(() => Array.from(document.querySelectorAll('.tree-item.doc-item')).map(d => d.querySelector('.tree-label')?.textContent));
  console.log('R2 树文档项:', JSON.stringify(treeDiag));
  await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('.tree-item.doc-item'));
    const vue = items.find(i => i.querySelector('.tree-label')?.textContent?.includes('Vue 3'));
    const tip = items.find(i => i.querySelector('.tree-label')?.textContent?.includes('Tiptap'));
    if (vue) vue.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    if (tip) tip.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await page.waitForTimeout(2000);
  const r2 = await page.evaluate(() => {
    const tabEls = Array.from(document.querySelectorAll('.tab:not(.hidden)'));
    const tabs = tabEls.map(t => t.querySelector('.tab-title')?.textContent);
    const dup = tabs.length !== new Set(tabs).size;
    const activeTab = tabEls.find(t => t.className.includes('active'))?.querySelector('.tab-title')?.textContent || '';
    const title = document.querySelector('.doc-title')?.value || '';
    const engine = document.querySelector('.ne-engine')?.textContent?.substring(0, 40) || '';
    const match = activeTab.includes('Tiptap') && title.includes('Tiptap') && engine.includes('Tiptap');
    return { dup, match, activeTab, title, engine };
  });
  check('R2 无重复 tab', !r2.dup, `tabs=${JSON.stringify(r2)}`);
  check('R2 标题/内容/激活 tab 一致', r2.match, `active=${r2.activeTab} title=${r2.title} engine=${r2.engine}`);

  // ── R3: 空文档输入 "/" 弹出 slash 面板 ──
  await reset(page);
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('zhixu-mock-data'));
    s.documents.push({
      id: 'doc-empty-r3', categoryId: 'cat-frontend', title: '空文档R3',
      content: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    });
    localStorage.setItem('zhixu-mock-data', JSON.stringify(s));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await openDocByTitle(page, '空文档R3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);
  const eb = await page.locator('.ne-engine').boundingBox();
  await page.mouse.click(eb.x + eb.width / 2, eb.y + 60);
  await page.waitForTimeout(400);
  await page.keyboard.type('/', { delay: 50 });
  await page.waitForTimeout(1200);
  const slashVisible = await page.evaluate(() => {
    const m = document.querySelector('.ne-ui-slash-card-select-menu, [class*="slash-card-select"]');
    return m && getComputedStyle(m).display !== 'none' && m.getBoundingClientRect().width > 50;
  });
  check('R3 空文档输入 / 弹出 slash 面板', !!slashVisible);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ── R4: 切 tab 后 insert-card 自动可用（编辑器已聚焦） ──
  await openDocByTitle(page, 'Vue 3');
  await page.waitForTimeout(2000);
  await page.locator('.tab', { hasText: 'Vue 3' }).first().click();
  await page.waitForTimeout(1800);
  const r4 = await page.evaluate(() => {
    const b = document.querySelector('.ne-ui-toolbar-insert-card');
    const active = document.activeElement;
    return {
      disabled: b ? b.disabled : 'n/a',
      focusedInEditor: !!document.querySelector('.ne-engine')?.contains(active)
    };
  });
  check('R4 切 tab 后 insert-card enabled', r4.disabled === false, JSON.stringify(r4));

  // ── R5: 右键"新增文档"必须是空白文档 ──
  await reset(page);
  await openDocByTitle(page, 'Vue 3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);
  const cat = page.locator('.tree-item.cat-item.level-2', { hasText: '前端' }).first();
  const cb = await cat.boundingBox();
  if (cb) {
    await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2, { button: 'right' });
    await page.waitForTimeout(500);
    const menuItem = page.locator('.context-menu .menu-item', { hasText: '新增文档' }).first();
    const mb = await menuItem.boundingBox();
    if (mb) {
      await page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
    }
  }
  await page.waitForTimeout(3000);
  const r5 = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine');
    return {
      engineLen: engine?.textContent?.length || 0,
      activeTab: Array.from(document.querySelectorAll('.tab')).find(t => t.className.includes('active'))?.querySelector('.tab-title')?.textContent || ''
    };
  });
  check('R5 新建文档为空白', r5.engineLen === 0, `len=${r5.engineLen}`);

  // ── R6: 列表末尾空列表项中输入 / → 自动转段落并弹出 slash 面板 ──
  await reset(page);
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('zhixu-mock-data'));
    s.documents.push({
      id: 'doc-list-r6', categoryId: 'cat-frontend', title: '列表文档R6',
      content: '<div class="lake-content"><ol class="ne-ol"><li class="ne-li"><span class="ne-text">列表项内容</span></li></ol></div>',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    });
    localStorage.setItem('zhixu-mock-data', JSON.stringify(s));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
  await openDocByTitle(page, '列表文档R6');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);

  // 点击列表项文本末尾 → End → Enter 新建空列表项 → 输入 /
  const liPos = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine');
    const walker = document.createTreeWalker(engine, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const t = node.textContent || '';
      if (t.includes('列表项内容')) {
        node.parentElement.scrollIntoView({ block: 'center' });
        const r = document.createRange();
        r.setStart(node, t.length - 2);
        r.setEnd(node, t.length - 1);
        const rect = r.getBoundingClientRect();
        return { x: rect.x + 2, y: rect.y + rect.height / 2 };
      }
    }
    return null;
  });
  if (liPos) {
    await page.mouse.click(liPos.x, liPos.y);
    await page.waitForTimeout(300);
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
    await page.keyboard.type('/', { delay: 50 });
    await page.waitForTimeout(1500);
  }
  const r6 = await page.evaluate(() => {
    const m = document.querySelector('.ne-ui-slash-card-select-menu, [class*="slash-card-select"]');
    return {
      slashVisible: !!(m && getComputedStyle(m).display !== 'none' && m.getBoundingClientRect().width > 50)
    };
  });
  check('R6 列表项输入 / 弹出 slash 面板', r6.slashVisible, JSON.stringify(r6));

  // ── R7: 滚动到文档下方输入 / → slash 弹窗紧贴 / 符号 ──
  await reset(page);
  const longHtml = '<div class="lake-content">' + Array.from({ length: 30 }, (_, i) =>
    `<p class="ne-p"><span class="ne-text">第${i + 1}段 测试内容文字用于滚动定位验证，内容足够长以便产生滚动条。</span></p>`
  ).join('') + '</div>';
  await page.evaluate((h) => {
    const s = JSON.parse(localStorage.getItem('zhixu-mock-data'));
    s.documents.push({
      id: 'doc-long-r7', categoryId: 'cat-frontend', title: '长文档R7',
      content: h, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    });
    localStorage.setItem('zhixu-mock-data', JSON.stringify(s));
  }, longHtml);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
  await openDocByTitle(page, '长文档R7');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);

  // 滚动到末尾
  await page.evaluate(() => {
    const sc = document.querySelector('.ne-editor-wrap');
    if (sc) sc.scrollTop = sc.scrollHeight;
  });
  await page.waitForTimeout(600);
  // 点击末尾段落 → 输入 /
  const lastP = page.locator('.ne-engine ne-p').last();
  const lb = await lastP.boundingBox();
  await page.mouse.click(lb.x + 60, lb.y + lb.height / 2);
  await page.waitForTimeout(300);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await page.keyboard.type('/', { delay: 50 });
  await page.waitForTimeout(1500);

  const r7 = await page.evaluate(() => {
    const pop = document.querySelector('.ne-ui-boundary-popover, .ne-ui-search-card-menu');
    const engine = document.querySelector('.ne-engine');
    let slashY = null;
    const walker = document.createTreeWalker(engine, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const t = node.textContent || '';
      if (t.endsWith('/')) {
        const r = document.createRange();
        r.setStart(node, t.length - 1);
        r.setEnd(node, t.length);
        const rect = r.getBoundingClientRect();
        slashY = rect.y;
        break;
      }
    }
    return {
      pop: pop ? { y: pop.getBoundingClientRect().y, h: pop.getBoundingClientRect().height } : null,
      slashY
    };
  });
  check('R7 滚动后 slash 弹窗可见', !!r7.pop, JSON.stringify(r7));
  check('R7 slash 弹窗紧贴 / 符号', !!r7.pop && r7.slashY !== null && r7.pop.y + r7.pop.h <= r7.slashY + 50 && r7.pop.y + r7.pop.h >= r7.slashY - 460,
    `pop.y=${r7.pop?.y} slashY=${r7.slashY}`);

  await browser.close();
  console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
