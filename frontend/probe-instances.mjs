/**
 * 探测 YuqueRichText 组件的 ref 结构和可用方法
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
  await page.waitForTimeout(4000);

  // 深度探测 Vue 实例
  const probe = await page.evaluate(() => {
    const results = { errors: [] };

    try {
      const appEl = document.querySelector('#app');
      if (!appEl?.__vue_app__) {
        results.errors.push('no vue app');
        return results;
      }

      const rootInstance = appEl.__vue_app__._instance;
      
      // 遍历所有组件实例
      const instances = [];
      const walk = (inst, depth = 0) => {
        if (!inst || depth > 25) return;
        
        const name = inst.type?.name || inst.type?.__name || '?';
        const setupState = inst.setupState || {};
        const exposed = inst.exposed || {};
        const proxy = inst.proxy || {};
        
        // 检查是否有 editorRef
        const hasEditorRef = !!setupState.editorRef;
        const hasEditor = !!setupState.editor;
        
        // 检查 proxy 上的方法
        const proxyKeys = Object.keys(proxy).filter(k => {
          const type = typeof proxy[k];
          return type === 'function' && !k.startsWith('_');
        });
        
        // 检查 exposed 方法
        const exposedMethods = Object.keys(exposed).filter(k => typeof exposed[k] === 'function');
        
        // 检查 editorRef.value 的结构
        let editorRefInfo = null;
        if (hasEditorRef && setupState.editorRef) {
          const refValue = setupState.editorRef.value;
          if (refValue) {
            editorRefInfo = {
              type: typeof refValue,
              keys: Object.keys(refValue).slice(0, 20),
              methods: Object.keys(refValue).filter(k => typeof refValue[k] === 'function').slice(0, 20),
              hasSetContent: typeof refValue.setContent === 'function',
              hasSetValue: typeof refValue.setValue === 'function',
              hasGetValue: typeof refValue.getValue === 'function',
              hasGetContent: typeof refValue.getContent === 'function',
            };
          }
        }
        
        // 检查 setupState 中与 editor 相关的所有 key
        const editorRelatedKeys = Object.keys(setupState).filter(k => 
          k.toLowerCase().includes('editor') || 
          k.toLowerCase().includes('content') ||
          k.toLowerCase().includes('value') ||
          k.toLowerCase().includes('ref')
        );
        
        if (hasEditorRef || editorRelatedKeys.length > 0 || name.includes('Yuque')) {
          instances.push({
            depth,
            name,
            hasEditorRef,
            editorRefInfo,
            editorRelatedKeys,
            proxyMethodCount: proxyKeys.length,
            exposedMethods: exposedMethods.slice(0, 10),
            setupKeys: Object.keys(setupState).slice(0, 20),
          });
        }
        
        // 递归
        if (inst.subTree?.component) walk(inst.subTree.component, depth + 1);
        if (inst.vnode?.component && inst.vnode.component !== inst.subTree?.component) {
          walk(inst.vnode.component, depth + 1);
        }
        if (Array.isArray(inst.subTree?.children)) {
          for (const child of inst.subTree.children) {
            if (typeof child === 'object' && child?.component) {
              walk(child.component, depth + 1);
            }
          }
        }
      };

      walk(rootInstance);
      results.instances = instances;
      results.totalCount = instances.length;
      
    } catch (e) {
      results.errors.push(e.message);
    }

    return results;
  });

  console.log('=== 组件实例探测 ===\n');
  console.log(JSON.stringify(probe, null, 2));

  // 尝试通过 proxy 直接调用 setContent
  const directInject = await page.evaluate(async () => {
    try {
      const appEl = document.querySelector('#app');
      const app = appEl?.__vue_app__;
      if (!app) return { error: 'no app' };

      const rootInstance = app._instance;
      let foundEditor = null;
      
      const walk = (inst, depth = 0) => {
        if (!inst || depth > 25 || foundEditor) return;
        
        const name = inst.type?.name || inst.type?.__name || '';
        const setupState = inst.setupState || {};
        const proxy = inst.proxy || {};
        
        // 检查 YuqueRichText 组件
        if (name === 'YuqueRichText' || name.includes('yuque')) {
          foundEditor = { instance: inst, name, proxyKeys: Object.keys(proxy) };
          return;
        }
        
        // 或者检查 setupState.editorRef
        if (setupState.editorRef) {
          foundEditor = { instance: inst, name: 'hasEditorRef', refKeys: Object.keys(setupState.editorRef) };
          return;
        }
        
        if (inst.subTree?.component) walk(inst.subTree.component, depth + 1);
        if (inst.vnode?.component && inst.vnode.component !== inst.subTree?.component) {
          walk(inst.vnode.component, depth + 1);
        }
        if (Array.isArray(inst.subTree?.children)) {
          for (const child of inst.subTree.children) {
            if (typeof child === 'object' && child?.component) {
              walk(child.component, depth + 1);
            }
          }
        }
      };

      walk(rootInstance);
      
      if (!foundEditor) return { success: false, error: 'editor not found' };
      
      const proxy = foundEditor.instance.proxy;
      const testHTML = '<h1>Test</h1><p>This is a test</p>';
      
      // 尝试各种方法
      const methods = ['setContent', 'setValue', 'insertContent', 'insertHTML'];
      for (const m of methods) {
        if (typeof proxy[m] === 'function') {
          proxy[m](testHTML, 'text/html');
          return { success: true, method: m, name: foundEditor.name };
        }
      }
      
      // 尝试通过 editorRef.value
      const setupState = foundEditor.instance.setupState;
      if (setupState.editorRef?.value) {
        const refVal = setupState.editorRef.value;
        for (const m of methods) {
          if (typeof refVal[m] === 'function') {
            refVal[m](testHTML);
            return { success: true, method: `ref.${m}`, name: foundEditor.name };
          }
        }
      }
      
      return { 
        success: false, 
        error: 'no method found',
        name: foundEditor.name,
        availableProxyKeys: Object.keys(proxy).filter(k => typeof proxy[k] !== 'function').slice(0, 10),
        proxyMethodNames: Object.keys(proxy).filter(k => typeof proxy[k] === 'function').slice(0, 20),
      };
    } catch (e) {
      return { error: e.message, stack: e.stack };
    }
  });

  console.log('\n=== 直接注入测试 ===');
  console.log(JSON.stringify(directInject, null, 2));

  await page.screenshot({ path: 'D:/Code/MyTest/GoDemo/frontend/probe-instances.png' });
  await browser.close();
}

main().catch(console.error);
