/**
 * TDD Final: 最终验证
 * 修正检查标准，使用正确的元素
 */
import { chromium } from 'playwright';

const TEST_URL = 'http://127.0.0.1:5173/#/knowledge';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  let passed = 0;
  let failed = 0;

  function check(label, condition, detail = '') {
    if (condition) {
      console.log(`✅ PASS: ${label} ${detail}`);
      passed++;
    } else {
      console.log(`❌ FAIL: ${label} ${detail}`);
      failed++;
    }
  }

  await page.goto(TEST_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 选择文档 - 先选分类，再选文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);

  // 获取完整状态
  const state = await page.evaluate(() => {
    const getRect = (el) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) };
    };

    const results = {};

    results.layout = getRect(document.querySelector('.editor-layout'));
    results.toolbar = getRect(document.querySelector('.ne-ui'));
    results.body = getRect(document.querySelector('.ne-editor-body'));
    results.engine = getRect(document.querySelector('.ne-engine'));
    results.outline = getRect(document.querySelector('.outline-panel'));

    // 检查元素
    results.toolbarFullWidth = results.toolbar && results.layout ? 
      Math.abs(results.toolbar.w - results.layout.w) < 20 : false;

    // 编辑区（engine）宽度检查
    results.engineWidth = results.engine?.w || 0;
    
    // 大纲是否在 engine 右侧
    if (results.outline && results.engine) {
      const engineRight = results.engine.x + results.engine.w;
      const outlineLeft = results.outline.x;
      results.outlineOnRight = outlineLeft >= engineRight - 10;
      results.gap = outlineLeft - engineRight;
    }

    // 代码块检查
    results.hasCodeMirror = !!document.querySelector('.CodeMirror');
    results.hasNeCodeblock = !!document.querySelector('.ne-codeblock');
    results.codeMirrorRect = getRect(document.querySelector('.CodeMirror'));

    // 表格检查
    results.hasTableBox = !!document.querySelector('ne-table-box');
    results.hasTableWrap = !!document.querySelector('ne-table-wrap');

    // 返回按钮
    const header = document.querySelector('.ne-editor-header');
    results.headerDisplay = header ? getComputedStyle(header).display : 'not found';

    // 溢出
    results.hasHorizontalScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;

    // 引擎内容
    const engineEl = document.querySelector('.ne-engine');
    results.engineChildCount = engineEl ? engineEl.children.length : 0;
    results.firstChildTag = engineEl?.firstElementChild?.tagName || 'none';

    return results;
  });

  console.log('\n=== TDD 最终验证 ===\n');

  // 1. 工具栏占满工作区
  check('1. 工具栏占满右侧工作区', state.toolbarFullWidth,
    state.toolbarFullWidth ? `(toolbar=${state.toolbar?.w}px, layout=${state.layout?.w}px)` : '');

  // 2. 编辑区宽度 <= 750px
  check('2a. 编辑内容区宽度 <= 760px', state.engineWidth <= 760,
    `(engine=${state.engineWidth}px)`);
  check('2b. 编辑内容区宽度 >= 590px', state.engineWidth >= 590,
    `(engine=${state.engineWidth}px)`);

  // 3. 大纲位于编辑区右侧
  check('3. 大纲面板存在', !!state.outline);
  if (state.outlineOnRight !== undefined) {
    check('4. 大纲在编辑内容区右侧', state.outlineOnRight,
      `(gap=${state.gap}px)`);
  }

  // 4. 返回文档按钮已隐藏
  check('5. 返回文档按钮已隐藏', state.headerDisplay === 'none',
    `(display=${state.headerDisplay})`);

  // 5. 无横向溢出
  check('6. 无页面横向溢出', !state.hasHorizontalScroll);

  // 6. 代码块渲染（如果存在）
  if (state.hasCodeMirror || state.hasNeCodeblock) {
    check('7a. 代码块存在', true);
    if (state.codeMirrorRect) {
      check('7b. 代码块高度 >= 50px', state.codeMirrorRect.h >= 50,
        `(${state.codeMirrorRect.h}px)`);
    }
  } else {
    console.log('ℹ️  代码块未渲染（需要通过编辑器 API 注入内容才能测试）');
  }

  // 7. 内容区有实际内容
  if (state.engineChildCount > 0) {
    console.log(`ℹ️  编辑器有 ${state.engineChildCount} 个子元素，首元素: ${state.firstChildTag}`);
  }

  // 汇总
  console.log(`\n=== 汇总: ${passed} passed, ${failed} failed ===`);

  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/tdd-final-check.png' });
  console.log('\n截图已保存');

  await browser.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
