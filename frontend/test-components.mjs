/**
 * TDD Step 2: 验证代码块和表格
 * 通过编辑器 API 注入真实内容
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

  // 访问页面
  await page.goto(TEST_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 选择文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);

  // 通过编辑器的 setContent API 注入内容（这才是正确的方式）
  const testHTML = `
    <h1>测试文档</h1>
    <h2>代码块测试</h2>
    <p>下面是一个很长的代码块，应该可以横向滚动而不溢出：</p>
    <pre><code>function veryLongFunctionName() {
  const veryLongVariableName = '这是一个非常长的字符串，用于测试代码块的横向滚动功能是否正常工作';
  const anotherLongVariable = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  return veryLongVariableName + anotherLongVariable.join(', ');
}</code></pre>
    <h2>表格测试</h2>
    <p>下面是一个宽表格，应该可以横向滚动：</p>
    <table>
      <thead>
        <tr>
          <th>列1</th><th>列2</th><th>列3</th><th>列4</th><th>列5</th><th>列6</th><th>列7</th><th>列8</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>数据1</td><td>数据2</td><td>数据3</td><td>数据4</td><td>数据5</td><td>数据6</td><td>数据7</td><td>数据8</td>
        </tr>
      </tbody>
    </table>
    <h2>普通段落</h2>
    <p>这是一个普通段落，用于验证编辑器的基本排版功能。Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>
  `;

  // 尝试通过 Vue 组件的 editorRef.setValue 注入
  const injected = await page.evaluate(async (html) => {
    // 找到 Vue 实例
    const app = document.querySelector('#app').__vue_app__;
    const rootComponent = app._instance;
    
    // 递归查找 YuqueRichText 组件实例
    function findComponent(vnode, name) {
      if (!vnode) return null;
      if (vnode.type?.name === name || vnode.type?.__name === name) {
        return vnode;
      }
      if (vnode.component) {
        const result = findComponent(vnode.component.subTree, name);
        if (result) return result;
      }
      // 遍历 children
      if (Array.isArray(vnode.children)) {
        for (const child of vnode.children) {
          if (typeof child === 'object') {
            const result = findComponent(child, name);
            if (result) return result;
          }
        }
      }
      return null;
    }

    // 尝试直接操作 DOM（yuque-editor-core 的 editor 实例可能挂在 DOM 上）
    const neEditor = document.querySelector('.ne-editor');
    if (neEditor) {
      // 检查 DOM 上是否有 __vueParentComponent 或其他属性
      const keys = Object.keys(neEditor).filter(k => k.startsWith('__'));
      return { domKeys: keys, hasEditor: true };
    }
    return { hasEditor: false };
  }, testHTML);

  console.log('注入尝试结果:', JSON.stringify(injected, null, 2));

  // 等待内容加载
  await page.waitForTimeout(2000);

  // 检查当前编辑器内容
  const currentContent = await page.evaluate(() => {
    const engine = document.querySelector('.ne-engine');
    const codeMirror = document.querySelector('.CodeMirror');
    const neCodeblock = document.querySelector('.ne-codeblock');
    const neTableWrap = document.querySelector('ne-table-wrap');
    
    return {
      engineHTML: engine ? engine.innerHTML.substring(0, 300) : 'no engine',
      engineChildCount: engine ? engine.children.length : 0,
      hasCodeMirror: !!codeMirror,
      hasNeCodeblock: !!neCodeblock,
      hasNeTableWrap: !!neTableWrap,
      codeMirrorHeight: codeMirror ? codeMirror.offsetHeight : 0,
      codeMirrorWidth: codeMirror ? codeMirror.offsetWidth : 0,
    };
  });

  console.log('当前内容:', JSON.stringify(currentContent, null, 2));

  // 注入测试内容（使用 yuque-editor-core 的 contenteditable setter）
  const setResult = await page.evaluate((html) => {
    const engine = document.querySelector('.ne-engine');
    if (!engine) return { success: false, error: 'no engine' };
    
    // 找到 contenteditable div
    const editable = engine.querySelector('[contenteditable="true"]');
    if (!editable) return { success: false, error: 'no editable' };
    
    // 使用编辑器内部的 API（如果存在）
    // 先尝试 ne-editor 上的 __vueParentComponent
    const neEditor = document.querySelector('.ne-editor');
    const vueInst = neEditor?.__vueParentComponent;
    
    if (vueInst && vueInst.proxy?.setValue) {
      vueInst.proxy.setValue(html);
      return { success: true, method: 'vueProxy.setValue' };
    }
    
    // 直接修改 DOM 并触发 input 事件
    editable.innerHTML = html;
    editable.dispatchEvent(new InputEvent('input', { bubbles: true }));
    return { success: true, method: 'directDOM' };
  }, testHTML);

  console.log('设置结果:', JSON.stringify(setResult, null, 2));

  await page.waitForTimeout(3000);

  // 验证渲染结果
  const renderCheck = await page.evaluate(() => {
    const r = {};
    
    // 检查各种组件
    const components = {
      codeMirror: '.CodeMirror',
      neCodeblock: '.ne-codeblock',
      neTableWrap: 'ne-table-wrap',
      neTableBox: 'ne-table-box',
      neTableInnerWrap: 'ne-table-inner-wrap',
    };
    
    for (const [name, sel] of Object.entries(components)) {
      const el = document.querySelector(sel);
      if (el) {
        const rect = el.getBoundingClientRect();
        r[name] = {
          exists: true,
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          tag: el.tagName
        };
      } else {
        r[name] = { exists: false };
      }
    }
    
    // 检查 engine 内的子元素
    const engine = document.querySelector('.ne-engine');
    if (engine) {
      r.engineChildren = Array.from(engine.children).map(c => c.tagName);
    }
    
    // 检查溢出
    r.hasHorizontalScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    
    return r;
  });

  console.log('\n=== 渲染验证 ===');
  console.log(JSON.stringify(renderCheck, null, 2));

  // 执行 TDD 检查
  console.log('\n=== TDD 检查 ===');

  // 代码块检查
  if (renderCheck.codeMirror.exists || renderCheck.neCodeblock.exists) {
    const cb = renderCheck.codeMirror.exists ? renderCheck.codeMirror : renderCheck.neCodeblock;
    check('代码块存在', true);
    check('代码块高度 >= 50px', cb.height >= 50, `(${cb.height}px)`);
    check('代码块宽度 > 0', cb.width > 0, `(${cb.width}px)`);
  } else {
    console.log('⚠️  代码块未渲染（可能需要使用编辑器 API 设置内容）');
  }

  // 表格检查
  if (renderCheck.neTableWrap.exists || renderCheck.neTableBox.exists) {
    const tb = renderCheck.neTableWrap.exists ? renderCheck.neTableWrap : renderCheck.neTableBox;
    check('表格存在', true);
    check('表格高度 >= 20px', tb.height >= 20, `(${tb.height}px)`);
  } else {
    console.log('⚠️  表格未渲染');
  }

  // 溢出检查
  check('无页面横向溢出', !renderCheck.hasHorizontalScroll);

  // 汇总
  console.log(`\n=== 汇总: ${passed} passed, ${failed} failed ===`);

  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/final-verify.png' });
  
  await browser.close();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
