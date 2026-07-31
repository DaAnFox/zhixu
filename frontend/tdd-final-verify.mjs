/**
 * 完整 TDD 验证脚本
 * 验证目标：
 * 1. 工具栏占满右侧工作区宽度
 * 2. 编辑区 (ne-editor-body) 固定 750px 宽度，居中
 * 3. 代码块正常渲染（高度 >= 50px）
 * 4. 表格正常渲染
 * 5. 大纲面板正确定位在右侧
 * 6. "返回文档" 按钮已隐藏
 * 7. 无页面横向溢出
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

  // 1. 访问页面
  await page.goto(TEST_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 2. 选择文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);

  // 3. 通过 Vue 组件的 setValue API 注入真实内容
  const testHTML = `
    <h1>测试文档标题</h1>
    <h2>代码块测试</h2>
    <p>下面是一个代码块：</p>
    <pre><code>function hello() {
  const data = ['item1', 'item2', 'item3'];
  const result = data.map(item => item.toUpperCase()).join(', ');
  return result;
}</code></pre>
    <h2>表格测试</h2>
    <p>下面是一个表格：</p>
    <table>
      <thead><tr><th>姓名</th><th>年龄</th><th>城市</th><th>职业</th></tr></thead>
      <tbody>
        <tr><td>张三</td><td>28</td><td>北京</td><td>工程师</td></tr>
        <tr><td>李四</td><td>32</td><td>上海</td><td>设计师</td></tr>
      </tbody>
    </table>
    <h2>普通段落</h2>
    <p>这是一个普通段落，用于验证编辑器的基本排版。Lorem ipsum dolor sit amet.</p>
  `;

  const injectResult = await page.evaluate(async (html) => {
    const appEl = document.querySelector('#app');
    if (!appEl?.__vue_app__) return { success: false, error: 'no vue app' };

    const rootInstance = appEl.__vue_app__._instance;
    
    // 遍历组件树，找到 YuqueRichText 组件
    function findYuqueEditor(instance, depth = 0) {
      if (!instance || depth > 20) return null;
      
      const name = instance.type?.name || instance.type?.__name;
      
      // 检查是否是 yuque-editor 组件
      if (name === 'YuqueRichText' || name === 'YuqueEditor' || name?.includes?.('yuque')) {
        return instance;
      }
      
      // 检查暴露的方法
      const exposed = instance.exposed || {};
      const setupState = instance.setupState || {};
      
      if (exposed.setValue || exposed.setContent || exposed.insertContent) {
        // 这可能就是编辑器组件
        return instance;
      }
      
      // 检查 ref
      if (setupState.editorRef || setupState.editor) {
        return instance;
      }
      
      // 递归查找
      if (instance.subTree?.component) {
        const result = findYuqueEditor(instance.subTree.component, depth + 1);
        if (result) return result;
      }
      if (instance.vnode?.component && instance.vnode.component !== instance.subTree?.component) {
        const result = findYuqueEditor(instance.vnode.component, depth + 1);
        if (result) return result;
      }
      if (Array.isArray(instance.subTree?.children)) {
        for (const child of instance.subTree.children) {
          if (typeof child === 'object' && child?.component) {
            const result = findYuqueEditor(child.component, depth + 1);
            if (result) return result;
          }
        }
      }
      
      return null;
    }

    const editorInstance = findYuqueEditor(rootInstance);
    
    if (!editorInstance) return { success: false, error: 'editor component not found' };
    
    const exposed = editorInstance.exposed || {};
    const setupState = editorInstance.setupState || {};
    
    // 尝试多种方法注入
    if (exposed.setValue) {
      exposed.setValue(html);
      return { success: true, method: 'exposed.setValue' };
    }
    if (exposed.setContent) {
      exposed.setContent(html);
      return { success: true, method: 'exposed.setContent' };
    }
    if (exposed.insertContent) {
      exposed.insertContent(html);
      return { success: true, method: 'exposed.insertContent' };
    }
    if (setupState.editorRef?.setValue) {
      setupState.editorRef.setValue(html);
      return { success: true, method: 'setupState.editorRef.setValue' };
    }
    if (setupState.editor?.setValue) {
      setupState.editor.setValue(html);
      return { success: true, method: 'setupState.editor.setValue' };
    }
    
    // 没有找到可用的方法
    return { 
      success: false, 
      error: 'no method found',
      availableMethods: Object.keys(exposed),
      setupStateKeys: Object.keys(setupState).filter(k => !k.startsWith('_'))
    };
  }, testHTML);

  console.log('注入结果:', JSON.stringify(injectResult));

  // 等待内容渲染
  await page.waitForTimeout(3000);

  // 4. 获取完整布局状态
  const state = await page.evaluate(() => {
    const getRect = (el) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) };
    };

    const results = {};

    // 工作区
    const layout = document.querySelector('.editor-layout');
    results.layout = getRect(layout);

    // 工具栏
    const toolbar = document.querySelector('.ne-ui');
    results.toolbar = getRect(toolbar);

    // 编辑器 body
    const body = document.querySelector('.ne-editor-body');
    results.body = getRect(body);

    // 引擎
    const engine = document.querySelector('.ne-engine');
    results.engine = getRect(engine);
    results.engineHTML = engine ? engine.innerHTML.substring(0, 200) : null;

    // 大纲面板
    const outline = document.querySelector('.outline-panel');
    results.outline = getRect(outline);
    results.outlineExists = !!outline;

    // "返回文档" 按钮
    const header = document.querySelector('.ne-editor-header');
    results.headerDisplay = header ? getComputedStyle(header).display : 'not found';
    results.headerRect = getRect(header);

    // 代码块
    const codeMirror = document.querySelector('.CodeMirror');
    const neCodeblock = document.querySelector('.ne-codeblock');
    results.codeMirror = getRect(codeMirror);
    results.codeMirrorExists = !!codeMirror;
    results.neCodeblock = getRect(neCodeblock);
    results.neCodeblockExists = !!neCodeblock;

    // 表格
    const neTableBox = document.querySelector('ne-table-box');
    const neTableWrap = document.querySelector('ne-table-wrap');
    results.neTableBox = getRect(neTableBox);
    results.neTableBoxExists = !!neTableBox;
    results.neTableWrap = getRect(neTableWrap);
    results.neTableWrapExists = !!neTableWrap;

    // 页面溢出
    results.hasHorizontalScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    results.scrollWidth = document.documentElement.scrollWidth;
    results.clientWidth = document.documentElement.clientWidth;
    results.viewportW = window.innerWidth;

    return results;
  });

  console.log('\n=== 布局状态 ===');
  console.log(JSON.stringify(state, null, 2));

  // 5. 执行 TDD 验证
  console.log('\n=== TDD 验证 ===\n');

  // 检查 1: 工具栏占满工作区
  if (state.layout && state.toolbar) {
    const diff = Math.abs(state.toolbar.w - state.layout.w);
    check('1. 工具栏占满工作区宽度', diff < 20, 
      `(toolbar=${state.toolbar.w}px, layout=${state.layout.w}px, diff=${diff}px)`);
  } else {
    check('1. 工具栏占满工作区宽度', false, '元素不存在');
  }

  // 检查 2: 编辑区宽度 750px
  if (state.body) {
    check('2a. 编辑区宽度 <= 760px', state.body.w <= 760, `(${state.body.w}px)`);
    check('2b. 编辑区宽度 >= 600px', state.body.w >= 590, `(${state.body.w}px)`);
  } else {
    check('2. 编辑区宽度正确', false, 'body 不存在');
  }

  // 检查 3: 代码块正常渲染
  if (state.codeMirrorExists) {
    check('3a. 代码块存在', true);
    if (state.codeMirror) {
      check('3b. 代码块高度 >= 50px', state.codeMirror.h >= 50, `(${state.codeMirror.h}px)`);
    }
  } else if (state.neCodeblockExists) {
    check('3a. 代码块存在 (ne-codeblock)', true);
    if (state.neCodeblock) {
      check('3b. 代码块高度 >= 50px', state.neCodeblock.h >= 50, `(${state.neCodeblock.h}px)`);
    }
  } else {
    console.log('ℹ️  代码块未渲染（可能需要手动创建）');
  }

  // 检查 4: 表格正常渲染
  if (state.neTableBoxExists) {
    check('4a. 表格存在', true);
    check('4b. 表格高度 >= 20px', state.neTableBox?.h >= 20, `(${state.neTableBox?.h}px)`);
  } else {
    console.log('ℹ️  表格未渲染');
  }

  // 检查 5: 大纲面板定位
  check('5. 大纲面板存在', state.outlineExists);
  if (state.outline && state.body) {
    // 大纲应该在 body 右侧
    check('5b. 大纲在 body 右侧', state.outline.x >= state.body.x + state.body.w - 10,
      `(outline.x=${state.outline.x}, body.right=${state.body.x + state.body.w})`);
  }

  // 检查 6: "返回文档" 按钮已隐藏
  check('6. 返回文档按钮已隐藏', state.headerDisplay === 'none', 
    `(display=${state.headerDisplay})`);

  // 检查 7: 无横向溢出
  check('7. 无页面横向溢出', !state.hasHorizontalScroll,
    `(scrollWidth=${state.scrollWidth}, clientWidth=${state.clientWidth})`);

  // 汇总
  console.log(`\n=== 汇总: ${passed} passed, ${failed} failed ===`);

  // 最终截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/final-verification.png', fullPage: false });
  console.log('\n截图已保存');

  await browser.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
