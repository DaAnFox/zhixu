/**
 * 注入内容 - 模拟用户真实编辑流程
 * 先清空编辑器，再粘贴内容
 */
import { chromium } from 'playwright';

const TEST_URL = 'http://127.0.0.1:5173/#/knowledge';

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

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

  await page.goto(TEST_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // 选择文档
  const folders = page.locator('.tree-item.cat-item');
  if (await folders.count() > 0) await folders.first().click();
  await page.waitForTimeout(300);
  const docs = page.locator('.tree-item.doc-item');
  if (await docs.count() > 0) await docs.first().click();
  await page.waitForTimeout(3000);

  // 方法：模拟 Ctrl+A 全选，然后粘贴
  const injectResult = await page.evaluate(async (html) => {
    const engine = document.querySelector('.ne-engine');
    if (!engine) return { error: 'no engine' };

    // 使用 Clipboard API 设置内容，然后模拟粘贴
    // 先通过 DOM 修改
    const editable = engine.querySelector('[contenteditable="true"]') || engine;
    
    // 尝试通过 ne-editor 组件的方法
    const neEditor = document.querySelector('.ne-editor');
    
    // 查找 yuque-editor 的实例
    // 方法：通过 Vue 的 globalProperties 或者组件的 inject/provide
    // 在浏览器控制台可以通过：
    // document.querySelector('.ne-editor').__vue__
    
    let vueInstance = null;
    
    // 查找 __vue__ 
    const findVue = (el) => {
      let current = el;
      while (current) {
        if (current.__vue__) {
          return current.__vue__;
        }
        // 检查子元素
        for (const child of current.children) {
          const result = findVue(child);
          if (result) return result;
        }
        current = current.parentElement;
      }
      return null;
    };
    
    // 尝试从 app 根找
    const appEl = document.querySelector('#app');
    if (appEl?.__vue_app__) {
      const app = appEl.__vue_app__;
      // app._instance 是根实例
      const root = app._instance;
      
      // 遍历所有子实例
      const allInstances = [];
      const walk = (inst, depth = 0) => {
        if (!inst || depth > 15) return;
        allInstances.push({
          name: inst.type?.name || inst.type?.__name || '?',
          props: inst.props ? Object.keys(inst.props) : [],
          hasExposed: !!inst.exposed,
          exposedKeys: inst.exposed ? Object.keys(inst.exposed).slice(0, 10) : [],
          proxyMethods: inst.proxy ? Object.getOwnPropertyNames(Object.getPrototypeOf(inst.proxy)).slice(0, 10) : [],
        });
        
        // 递归子实例
        if (inst.subTree?.component) walk(inst.subTree.component, depth + 1);
        if (inst.vnode?.component && inst.vnode.component !== inst.subTree?.component) {
          walk(inst.vnode.component, depth + 1);
        }
        // children
        if (Array.isArray(inst.subTree?.children)) {
          for (const child of inst.subTree.children) {
            if (typeof child === 'object' && child?.component) {
              walk(child.component, depth + 1);
            }
          }
        }
      };
      walk(root);
      
      return { 
        instances: allInstances.filter(i => i.name !== '?'),
        total: allInstances.length
      };
    }
    
    return { error: 'no vue app found' };
  });

  console.log('=== Vue 实例探索 ===');
  console.log(JSON.stringify(injectResult, null, 2));

  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/vue-instance-explore.png' });
  await browser.close();
}

main().catch(console.error);
