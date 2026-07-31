/**
 * DOM 探索脚本：分析 yuque-editor-core 真实渲染结构
 * 简化版 - 专注关键元素
 */
import { chromium } from 'playwright';

const TEST_URL = 'http://127.0.0.1:5173/#/knowledge';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  await page.goto(TEST_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 选择文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);

  // 注入测试内容
  await page.evaluate(() => {
    const editable = document.querySelector('[contenteditable="true"]');
    if (editable) {
      editable.innerHTML = `
        <h1>Test</h1>
        <pre><code>function hello() { return "world"; }</code></pre>
        <table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>
        <p>Normal text</p>
      `;
      editable.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await page.waitForTimeout(3000);

  // 分析 DOM 结构
  const analysis = await page.evaluate(() => {
    const result = {};

    const selectors = {
      editorLayout: '.editor-layout',
      editorMain: '.editor-main',
      editorWrapper: '.editor-wrapper',
      outlinePanel: '.outline-panel',
      neEditor: '.ne-editor',
      neUI: '.ne-ui',
      neHeader: '.ne-editor-header',
      neBody: '.ne-editor-body',
      neEngine: '.ne-engine',
      neCodeblock: '.ne-codeblock',
      codeMirror: '.CodeMirror',
      cmScroller: '.CodeMirror-scroll',
      cmSizer: '.CodeMirror-sizer',
      neTableWrap: 'ne-table-wrap',
    };

    function getElInfo(selector) {
      const el = document.querySelector(selector);
      if (!el) return { exists: false };
      const rect = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        exists: true,
        tag: el.tagName,
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
        display: cs.display,
        position: cs.position,
        width: cs.width,
        height: cs.height,
        minHeight: cs.minHeight,
        maxWidth: cs.maxWidth,
        flex: cs.flex,
        flexDirection: cs.flexDirection,
        overflow: cs.overflow,
        overflowX: cs.overflowX,
        overflowY: cs.overflowY,
        childrenCount: el.children.length,
        childTags: Array.from(el.children).slice(0, 5).map(c => c.tagName),
        childClasses: Array.from(el.children).slice(0, 5).map(c => (c.className || '').toString().substring(0, 60)),
        inlineStyle: el.getAttribute('style')
      };
    }

    for (const [key, selector] of Object.entries(selectors)) {
      result[key] = getElInfo(selector);
    }

    // 检查 ne-editor-body 到 ne-engine 的完整链路
    const body = document.querySelector('.ne-editor-body');
    if (body) {
      const chain = [];
      let el = body;
      for (let i = 0; i < 8 && el; i++) {
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        chain.push({
          tag: el.tagName,
          class: (el.className || '').toString().substring(0, 60),
          rect: { w: Math.round(rect.width), h: Math.round(rect.height) },
          display: cs.display,
          position: cs.position,
          overflow: cs.overflow,
          flex: cs.flex,
          flexDir: cs.flexDirection,
          minH: cs.minHeight,
          maxW: cs.maxWidth,
          childrenCount: el.children.length
        });
        el = el.firstElementChild;
      }
      result.bodyToEngineChain = chain;
    }

    // CodeMirror 详情
    const cm = document.querySelector('.CodeMirror');
    if (cm) {
      result.codeMirrorDetail = {
        offsetHeight: cm.offsetHeight,
        offsetWidth: cm.offsetWidth,
        scrollHeight: cm.scrollHeight,
        clientHeight: cm.clientHeight,
        cmScrollerH: cm.querySelector('.CodeMirror-scroll')?.offsetHeight,
        cmSizerH: cm.querySelector('.CodeMirror-sizer')?.offsetHeight,
        cmSizerContent: cm.querySelector('.CodeMirror-sizer')?.textContent?.substring(0, 100),
        hasCode: cm.querySelectorAll('.cm-keyword, .cm-string, .cm-number').length,
      };
    }

    // 页面整体
    result.page = {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      hasHorizontalScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      viewport: { w: window.innerWidth, h: window.innerHeight }
    };

    return result;
  });

  console.log('=== DOM 结构分析 ===\n');
  console.log(JSON.stringify(analysis, null, 2));

  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/dom-analysis.png' });
  console.log('\n截图已保存');

  await browser.close();
}

main().catch(console.error);
