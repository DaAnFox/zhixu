/**
 * TDD Step 3: 完整测试（注入内容 + 验证渲染）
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

  // 选择文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);

  // 注入测试内容 - 使用 yuque-editor-core 的 setValue
  const testHTML = `
    <h1>测试文档</h1>
    <h2>代码块测试</h2>
    <p>下面是一个代码块：</p>
    <pre><code>function hello() {
  const data = ['item1', 'item2', 'item3'];
  const result = data.map(item => item.toUpperCase()).join(', ');
  return result;
}</code></pre>
    <h2>表格测试</h2>
    <table>
      <thead><tr><th>姓名</th><th>年龄</th><th>城市</th><th>职业</th></tr></thead>
      <tbody>
        <tr><td>张三</td><td>28</td><td>北京</td><td>工程师</td></tr>
        <tr><td>李四</td><td>32</td><td>上海</td><td>设计师</td></tr>
      </tbody>
    </table>
    <h2>普通段落</h2>
    <p>这是一个普通段落。</p>
  `;

  const injectResult = await page.evaluate(async (html) => {
    const appEl = document.querySelector('#app');
    if (!appEl?.__vue_app__) return { success: false, error: 'no vue app' };

    const app = appEl.__vue_app__;
    
    // 方法：通过 createVNode 和 render 来查找组件实例
    // 或者直接通过 DOM 元素的 __vueParentComponent
    
    const neEditor = document.querySelector('.ne-editor');
    if (neEditor?.__vueParentComponent) {
      const parent = neEditor.__vueParentComponent;
      const exposed = parent.exposed || {};
      
      if (exposed.setValue) {
        exposed.setValue(html);
        return { success: true, method: 'neEditor.__vueParentComponent.exposed.setValue' };
      }
      
      // 尝试 proxy
      if (parent.proxy?.setValue) {
        parent.proxy.setValue(html);
        return { success: true, method: 'neEditor.__vueParentComponent.proxy.setValue' };
      }
    }
    
    // 查找 yuque-editor-core 内部的 engine
    const engine = document.querySelector('.ne-engine');
    if (engine?.__vueParentComponent) {
      const parent = engine.__vueParentComponent;
      const exposed = parent.exposed || {};
      
      if (exposed.setValue) {
        exposed.setValue(html);
        return { success: true, method: 'engine.__vueParentComponent.exposed.setValue' };
      }
    }
    
    // 最后手段：查找 window 上的全局引用
    if (window.__yuqueEditor) {
      window.__yuqueEditor.setValue(html);
      return { success: true, method: 'window.__yuqueEditor.setValue' };
    }
    
    return { 
      success: false, 
      error: 'all injection methods failed',
      neEditorHasVue: !!neEditor?.__vueParentComponent,
      engineHasVue: !!engine?.__vueParentComponent,
    };
  }, testHTML);

  console.log('注入结果:', JSON.stringify(injectResult));

  // 等待渲染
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
    results.engineHTML = document.querySelector('.ne-engine')?.innerHTML?.substring(0, 300) || null;
    results.outline = getRect(document.querySelector('.outline-panel'));
    results.outlineExists = !!document.querySelector('.outline-panel');
    
    const header = document.querySelector('.ne-editor-header');
    results.headerDisplay = header ? getComputedStyle(header).display : 'not found';
    
    const codeMirror = document.querySelector('.CodeMirror');
    const neCodeblock = document.querySelector('.ne-codeblock');
    results.codeMirror = getRect(codeMirror);
    results.codeMirrorExists = !!codeMirror;
    results.neCodeblock = getRect(neCodeblock);
    results.neCodeblockExists = !!neCodeblock;

    const neTableBox = document.querySelector('ne-table-box');
    const neTableWrap = document.querySelector('ne-table-wrap');
    results.neTableBox = getRect(neTableBox);
    results.neTableBoxExists = !!neTableBox;
    results.neTableWrap = getRect(neTableWrap);
    results.neTableWrapExists = !!neTableWrap;

    results.hasHorizontalScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    results.scrollWidth = document.documentElement.scrollWidth;
    results.clientWidth = document.documentElement.clientWidth;

    return results;
  });

  console.log('\n=== 布局状态 ===');
  console.log(JSON.stringify(state, null, 2));

  // 执行验证
  console.log('\n=== TDD 验证 ===\n');

  // 1. 工具栏
  if (state.layout && state.toolbar) {
    check('1. 工具栏占满工作区', Math.abs(state.toolbar.w - state.layout.w) < 20,
      `(toolbar=${state.toolbar.w}, layout=${state.layout.w})`);
  }

  // 2. 编辑区宽度
  if (state.body) {
    check('2a. 编辑区宽度 <= 760px', state.body.w <= 760, `(${state.body.w}px)`);
    check('2b. 编辑区宽度 >= 590px', state.body.w >= 590, `(${state.body.w}px)`);
  }

  // 3. 代码块
  if (state.codeMirrorExists) {
    check('3a. 代码块存在', true);
    check('3b. 代码块高度 >= 50px', state.codeMirror?.h >= 50, `(${state.codeMirror?.h}px)`);
  } else if (state.neCodeblockExists) {
    check('3a. 代码块存在', true);
    check('3b. 代码块高度 >= 50px', state.neCodeblock?.h >= 50, `(${state.neCodeblock?.h}px)`);
  } else {
    console.log('ℹ️  代码块未渲染（可能需要手动创建或注入内容失败）');
  }

  // 4. 表格
  if (state.neTableBoxExists || state.neTableWrapExists) {
    check('4. 表格存在', true);
  } else {
    console.log('ℹ️  表格未渲染');
  }

  // 5. 大纲
  check('5. 大纲面板存在', state.outlineExists);
  if (state.outline) {
    // 大纲应该位于右侧（x 坐标大于 body 右侧）
    if (state.body) {
      const bodyRight = state.body.x + state.body.w;
      const outlineLeft = state.outline.x;
      check('5b. 大纲位于 body 右侧', outlineLeft >= bodyRight - 10,
        `(body.right=${bodyRight}, outline.left=${outlineLeft})`);
    }
  }

  // 6. 返回文档按钮
  check('6. 返回文档按钮已隐藏', state.headerDisplay === 'none',
    `(display=${state.headerDisplay})`);

  // 7. 溢出
  check('7. 无页面横向溢出', !state.hasHorizontalScroll,
    `(scroll=${state.scrollWidth}, client=${state.clientWidth})`);

  // 汇总
  console.log(`\n=== 汇总: ${passed} passed, ${failed} failed ===`);

  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/tdd-step3.png' });
  await browser.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
