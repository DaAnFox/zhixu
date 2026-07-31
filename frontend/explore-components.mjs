/**
 * 注入内容到 yuque-editor-core 的正确方式
 * 使用 Vue 组件的 setContent API
 */
import { chromium } from 'playwright';

const TEST_URL = 'http://127.0.0.1:5173/#/knowledge';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  // 注入测试内容
  const testHTML = `
    <h1>测试文档</h1>
    <h2>代码块测试</h2>
    <p>下面是一个很长的代码块：</p>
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

  // 3. 尝试通过各种方式注入内容
  const result = await page.evaluate(async (html) => {
    // 方法1: 查找 Vue 应用实例
    const app = document.querySelector('#app')?.__vue_app__;
    if (!app) return { error: 'no vue app' };

    // 查找根组件实例
    const rootInstance = app._instance;
    
    // 递归遍历组件树，寻找 YuqueRichText
    function findComponentByName(instance, name) {
      if (!instance) return null;
      const comp = instance.type;
      if (comp?.name === name || comp?.__name === name) {
        return instance;
      }
      // 遍历子组件
      if (instance.subTree?.component) {
        const found = findComponentByName(instance.subTree.component, name);
        if (found) return found;
      }
      // 遍历 children
      if (Array.isArray(instance.subTree?.children)) {
        for (const child of instance.subTree.children) {
          if (typeof child === 'object' && child?.component) {
            const found = findComponentByName(child.component, name);
            if (found) return found;
          }
        }
      }
      // vnode
      if (instance.vnode?.component) {
        const found = findComponentByName(instance.vnode.component, name);
        if (found) return found;
      }
      return null;
    }

    // 查找所有可能的组件实例
    const components = [];
    function findAllComponents(instance, depth = 0) {
      if (!instance || depth > 20) return;
      const name = instance.type?.name || instance.type?.__name || 'Anonymous';
      const setupState = instance.setupState;
      const exposed = instance.exposed;
      
      // 检查是否有 setContent 方法
      if (instance.proxy?.setContent || instance.proxy?.setValue || setupState?.editorRef) {
        components.push({
          name,
          hasSetContent: !!instance.proxy?.setContent,
          hasSetValue: !!instance.proxy?.setValue,
          hasEditorRef: !!setupState?.editorRef,
          proxyKeys: Object.keys(instance.proxy || {}).slice(0, 20),
          setupStateKeys: Object.keys(setupState || {}).slice(0, 20),
          exposedKeys: Object.keys(exposed || {}).slice(0, 20),
        });
      }
      
      // 递归
      if (instance.subTree?.component) {
        findAllComponents(instance.subTree.component, depth + 1);
      }
      if (instance.vnode?.component && instance.vnode.component !== instance.subTree?.component) {
        findAllComponents(instance.vnode.component, depth + 1);
      }
      // children
      if (Array.isArray(instance.subTree?.children)) {
        for (const child of instance.subTree.children) {
          if (typeof child === 'object' && child?.component) {
            findAllComponents(child.component, depth + 1);
          }
        }
      }
    }

    findAllComponents(rootInstance);

    // 方法2: 通过 DOM 上的 data 属性查找
    const allEls = document.querySelectorAll('*');
    const vueEls = [];
    allEls.forEach(el => {
      const keys = Object.keys(el).filter(k => k.startsWith('__vue'));
      if (keys.length > 0) {
        vueEls.push({
          tag: el.tagName,
          class: (el.className || '').toString().substring(0, 50),
          vueKeys: keys,
        });
      }
    });

    return {
      components: components.slice(0, 5),
      vueElements: vueEls.slice(0, 10),
      totalComponentsFound: components.length,
    };
  }, testHTML);

  console.log('=== 组件探索结果 ===');
  console.log('找到的组件:', JSON.stringify(result.components, null, 2));
  console.log('Vue DOM 元素:', JSON.stringify(result.vueElements, null, 2));
  console.log('组件数量:', result.totalComponentsFound);

  // 截图
  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/component-explore.png' });

  await browser.close();
}

main().catch(console.error);
