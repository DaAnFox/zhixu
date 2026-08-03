# 知识模块编辑器稳定性修复实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复知识模块三个 bug——已保存内容被空快照覆盖丢失、多文档切换内容/标题串号、"/" 快捷插入偶发无法触发,并在不修改引擎触发条件的前提下补全周边体验。

**Architecture:** 数据安全问题的根因是"切换时清空全局 editorContent 触发防抖 watch 记录空快照"以及"异步切换缺少调用序校验"。修复策略:(1) 引入"切换中"标志抑制空快照;(2) 引入自增 token,异步结果过期即丢弃;(3) store 层对文档加载做防重入、对 tab 打开做去重;(4) 编辑器注入完成后自动聚焦正文段落,并新增空文档占位提示"输入 / 快速插入内容"。不修改 `doc.umd.js` 引擎触发条件(方案 B:保留"空段落触发 /"的原生设计)。

**Tech Stack:** Vue 3 (script setup) + Pinia + YuqueRichText (yuque-editor-core 0.0.7) + Playwright (浏览器回归)。

---

## 文件结构

**修改:**
- `frontend/src/views/KnowledgeBase.vue` — 切换竞态防护(空快照抑制、token 校验)、注入后自动聚焦、空文档占位提示
- `frontend/src/stores/knowledge.ts` — `loadDocContent` 防重入、`selectDocument`/`switchTab` tab 打开去重

**新建:**
- `frontend/tests/knowledge-regression.mjs` — Playwright 回归脚本(三个 bug 的验证,基于现有 dev server + browser-mock)

**不改:** `doc.umd.js`、`main.go`、`main.ts`、mock 数据层。

---

### Task 1: 回归测试脚本(先写,确认三个 bug 可被脚本捕获)

**Files:**
- Create: `frontend/tests/knowledge-regression.mjs`

- [ ] **Step 1: 编写回归脚本**

```javascript
/**
 * 知识模块编辑器回归测试（运行前提：frontend dev server 已启动在 5173）
 * 覆盖：
 *   R1 已保存内容不被切换清空（bug2）
 *   R2 快速切换不串号、不产生重复 tab（bug3）
 *   R3 空段落输入 "/" 弹出 slash 面板（方案 B 基线）
 *   R4 切 tab 后编辑器自动聚焦（insert-card 按钮 enabled）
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

async function reset(page) {
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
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
  check('R1 切换后已保存内容未被清空', r1 && r1.len > 0 && r1.head.includes('lake-content'), `len=${r1?.len}`);

  // ── R2: 快速切换不串号、无重复 tab ──
  await reset(page);
  await openDocByTitle(page, 'Vue 3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2000);
  await openDocByTitle(page, 'Tiptap');
  await page.waitForTimeout(1500);
  const tabVue = page.locator('.tab', { hasText: 'Vue 3' });
  const tabTiptap = page.locator('.tab', { hasText: 'Tiptap' });
  await tabVue.click();
  await page.waitForTimeout(30);
  await tabTiptap.click();
  await page.waitForTimeout(2000);
  const r2 = await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('.tab')).map(t => t.querySelector('.tab-title')?.textContent);
    const dup = tabs.length !== new Set(tabs).size;
    const activeTab = tabs.find((_, i) => document.querySelectorAll('.tab')[i].className.includes('active')) || '';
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

  await browser.close();
  console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 2: 运行脚本,确认当前代码下失败项与预期一致**

Run: `node frontend/tests/knowledge-regression.mjs`
Expected: R1 失败(内容被清空)、R4 失败(insert-card disabled);R3 通过(基线);R2 视时序通过/失败。

---

### Task 2: 空快照抑制(修复内容被清空)

**Files:**
- Modify: `frontend/src/views/KnowledgeBase.vue` — 在 `clearInjectTimer` 附近新增 `isSwitching` ref;在 `watch(editorContent)` 加守卫;在 `selectDocument`/`switchTabWithFlush`/`createDocument` 与 `handleEditorLoad` 中设置/复位。

- [ ] **Step 1: 新增切换中标志(约第 60 行,`clearInjectTimer` 定义之后)**

```typescript
/**
 * 切换中标志：切换文档时清空 editorContent 会触发防抖 watch，
 * 若不屏蔽会记录"空内容快照"，随后被 flush 落盘 → 覆盖真实内容。
 * 切换开始置 true，注入完成（或超时）后置 false。
 */
const isSwitching = ref(false)
```

- [ ] **Step 2: `watch(editorContent)` 增加守卫(第 667 行附近)**

```typescript
watch(editorContent, () => {
  if (!store.currentDoc) return
  // 切换中：editorContent 被主动清空，禁止记录空快照（防覆盖保存）
  if (isSwitching.value) return
  // 注入未完成时（pendingContent 尚存）不记录空内容快照
  if (pendingContent.value !== null && !editorContent.value) return
  pendingSave = {
    docId: store.currentDoc.id,
    content: editorContent.value,
    title: docTitle.value
  }
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flushPendingSave, 2000)
})
```

- [ ] **Step 3: `selectDocument` 设置标志(第 278 行,`flushPendingSave()` 之后)**

```typescript
  flushPendingSave()
  clearInjectTimer()
  isSwitching.value = true
  editorContent.value = ''
```

- [ ] **Step 4: `switchTabWithFlush` 设置标志(第 100 行,`clearInjectTimer()` 之后)**

```typescript
  flushPendingSave()
  clearInjectTimer()
  isSwitching.value = true
  editorContent.value = ''
```

- [ ] **Step 5: `createDocument` 设置标志(第 654 行,`clearInjectTimer()` 之后)**

```typescript
    flushPendingSave()
    clearInjectTimer()
    isSwitching.value = true
    editorContent.value = ''
```

- [ ] **Step 6: `handleEditorLoad` 注入完成后复位标志(注入定时器内,`editorContent.value = content` 之后)**

```typescript
        if (editorRef.value && typeof editorRef.value.setContent === 'function') {
          editorRef.value.setContent(content, 'text/html')
          editorContent.value = content
          isSwitching.value = false
          setTimeout(parseOutline, 200)
        } else {
          console.error('[Editor] editorRef 未就绪，重新入队 pendingContent')
          pendingContent.value = content
        }
```

- [ ] **Step 7: loading 超时兜底处同时复位标志(第 303 行附近)**

```typescript
  setTimeout(() => {
    if (isEditorLoading.value) {
      isEditorLoading.value = false
      isSwitching.value = false
      console.warn('[Editor] loading 超时，强制关闭')
    }
  }, 8000)
```

- [ ] **Step 8: 运行回归 R1,确认通过**

Run: `node frontend/tests/knowledge-regression.mjs`
Expected: R1 通过(切换后已保存内容不再被清空)。

- [ ] **Step 9: Commit**

```bash
git add frontend/src/views/KnowledgeBase.vue frontend/tests/knowledge-regression.mjs
git commit -m "fix: 抑制文档切换时的空内容快照，防止覆盖已保存内容"
```

---

### Task 3: 切换 token 校验(修复内容/标题串号)

**Files:**
- Modify: `frontend/src/views/KnowledgeBase.vue` — 新增 `switchSeq`;`selectDocument`/`switchTabWithFlush` 异步完成后校验 token,过期则丢弃。

- [ ] **Step 1: 新增切换序号(第 60 行 `isSwitching` 附近)**

```typescript
/**
 * 切换序号：selectDocument / switchTabWithFlush 是异步流程，
 * 快速连续切换时后完成的旧调用可能覆盖新文档的 pendingContent/docTitle。
 * 每次切换递增序号，异步恢复后校验：过期结果直接丢弃。
 */
let switchSeq = 0
```

- [ ] **Step 2: `selectDocument` 增加 token 校验(第 291 行 `await` 之后)**

```typescript
  // store.selectDocument 会切换 activeTabId（触发 :key 变化导致组件重建）
  // 同时若 doc.content 为空会调用 loadDocContent 加载完整内容
  await store.selectDocument(doc)

  // 若期间用户又切换了其他文档，丢弃本次过期结果，防止串号
  if (seq !== switchSeq) return

  // store.selectDocument 后 store.currentDoc 才是完整内容（loadDocContent 已写入）
  const fullDoc = store.currentDoc
```

并在函数开头(第 278 行)增加:

```typescript
async function selectDocument(doc: any) {
  searchKeyword.value = ''
  const seq = ++switchSeq

  // 先保存当前文档的未落盘修改，再切换（防抖保存竞态修复）
  flushPendingSave()
```

- [ ] **Step 3: `switchTabWithFlush` 增加 token 校验(第 100 行)**

```typescript
async function switchTabWithFlush(docId: string) {
  flushPendingSave()
  clearInjectTimer()
  const seq = ++switchSeq
  isSwitching.value = true
  editorContent.value = ''
  docTitle.value = doc?.title || ''
  store.switchTab(docId)
  isEditorLoading.value = true
  // 列表数据不含 content，异步加载完整内容后再注入
  if (doc && !doc.content) {
    await store.loadDocContent(docId)
  }
  // 切换期间又有新操作则丢弃过期结果
  if (seq !== switchSeq) return
  const full = store.currentDoc
  pendingContent.value = full?.content || ''
}
```

- [ ] **Step 4: 运行回归 R2,确认快速切换不再串号**

Run: `node frontend/tests/knowledge-regression.mjs`
Expected: R2 通过(标题/内容/激活 tab 一致)。

- [ ] **Step 5: Commit**

```bash
git add frontend/src/views/KnowledgeBase.vue
git commit -m "fix: 文档切换增加调用序校验，防止异步竞态导致内容串号"
```

---

### Task 4: store 层防重入与去重(修复重复 tab / 并发加载)

**Files:**
- Modify: `frontend/src/stores/knowledge.ts` — `loadDocContent` in-flight 复用;`selectDocument`/`switchTab` tab 打开原子化。

- [ ] **Step 1: `loadDocContent` 增加 in-flight 复用(第 57 行附近)**

```typescript
  /** 进行中的文档加载（按 docId 复用，防止并发重复请求与旧数据覆盖） */
  const inflightLoads = new Map<string, Promise<KnowledgeDoc | null>>()

  function loadDocContent(docId: string): Promise<KnowledgeDoc | null> {
    const existing = inflightLoads.get(docId)
    if (existing) return existing
    const p = (async () => {
      try {
        const doc = await GetKnowledgeDocument(docId)
        const idx = documents.value.findIndex(d => d.id === docId)
        if (idx >= 0) {
          documents.value[idx] = doc
        } else {
          documents.value.push(doc)
        }
        return doc
      } catch (e) {
        console.error('Failed to load doc:', e)
        return null
      } finally {
        inflightLoads.delete(docId)
      }
    })()
    inflightLoads.set(docId, p)
    return p
  }
```

注意:现有 `loadDocContent` 是 `async function`,需改为上述返回 Promise 的写法,并确认 `selectDocument` 中 `await loadDocContent(...)` 调用不受影响。

- [ ] **Step 2: `selectDocument` tab 打开去重(第 119 行附近)**

```typescript
  async function selectDocument(doc: KnowledgeDoc) {
    const existing = openTabs.value.find(t => t.docId === doc.id)
    if (existing) {
      existing.title = doc.title || existing.title
    } else {
      openTabs.value.push({
        docId: doc.id,
        title: doc.title,
        modified: false
      })
    }
    activeTabId.value = doc.id
    selectedCategoryId.value = doc.categoryId
    await loadDocContent(doc.id)
  }
```

同时将原来 `if (!doc.content) { await loadDocContent(doc.id) }` 改为无条件 `await loadDocContent(doc.id)`(in-flight 复用保证不重复请求,且保证 content 一定最新)。

- [ ] **Step 3: 运行回归 R1+R2,确认无回归**

Run: `node frontend/tests/knowledge-regression.mjs`
Expected: R1、R2 均通过。

- [ ] **Step 4: Commit**

```bash
git add frontend/src/stores/knowledge.ts
git commit -m "fix: 文档加载防重入与 tab 打开去重，消除重复标签与并发覆盖"
```

---

### Task 5: 编辑器自动聚焦 + 空文档占位提示(方案 B 体验)

**Files:**
- Modify: `frontend/src/views/KnowledgeBase.vue` — 注入完成后聚焦正文首段;新增空文档提示层与 `isEditorEmpty` 状态。

- [ ] **Step 1: 新增空文档状态(第 60 行附近)**

```typescript
const isEditorEmpty = ref(false)
```

- [ ] **Step 2: `handleEditorChange` 更新空状态(现有函数内)**

```typescript
function handleEditorChange(value: string) {
  editorContent.value = value
  store.markModified(store.activeTabId!)
  isEditorEmpty.value = !value || value.replace(/<[^>]*>/g, '').trim() === ''
  parseOutline()
}
```

- [ ] **Step 3: 注入完成后自动聚焦正文首段(handleEditorLoad 注入定时器内,`setTimeout(parseOutline, 200)` 之后追加)**

```typescript
          editorRef.value.setContent(content, 'text/html')
          editorContent.value = content
          isSwitching.value = false
          isEditorEmpty.value = !content || content.replace(/<[^>]*>/g, '').trim() === ''
          setTimeout(parseOutline, 200)

          // 自动聚焦到第一个正文段落开头，保证工具栏快捷插入可用
          setTimeout(() => {
            const engine = document.querySelector('.ne-engine')
            const firstP = engine?.querySelector('ne-p')
            if (firstP) {
              const range = document.createRange()
              range.selectNodeContents(firstP)
              range.collapse(true)
              const sel = window.getSelection()
              sel?.removeAllRanges()
              sel?.addRange(range)
              firstP.scrollIntoView({ block: 'nearest' })
            } else {
              editorRef.value?.focusToStart()
            }
          }, 300)
```

- [ ] **Step 4: 模板中新增空文档提示层(第 939 行 `<YuqueRichText>` 容器附近)**

```html
        <div class="editor-scroll-wrap">
          <YuqueRichText
            v-if="store.activeTabId"
            :key="store.activeTabId"
            ref="editorRef"
            :value="editorContent"
            :show-toolbar="true"
            :show-toc="false"
            :paragraph-spacing="true"
            :default-font-size="15"
            :upload-image="handleUploadImage"
            scheme="text/html"
            @change="handleEditorChange"
            @load="handleEditorLoad"
            @error="handleEditorError"
          />
          <!-- 空文档引导：提示用户输入 / 快速插入 -->
          <div
            v-if="isEditorEmpty && !isEditorLoading"
            class="editor-empty-tip"
            @click="editorRef?.focusToStart()"
          >
            输入 <span class="editor-empty-tip-key">/</span> 快速插入内容
          </div>
        </div>
```

- [ ] **Step 5: 样式(style 区块末尾追加)**

```css
/* 空文档引导提示（方案 B：保留"空段落输入 / 触发"的原生行为，用提示引导用户） */
.editor-empty-tip {
  position: absolute;
  top: 84px;
  left: 50%;
  transform: translateX(-50%);
  width: 830px;
  max-width: calc(100% - 80px);
  color: #b8bfc7;
  font-size: 15px;
  pointer-events: auto;
  cursor: text;
  user-select: none;
  z-index: 5;
}

.editor-empty-tip-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 20px;
  padding: 0 6px;
  margin: 0 2px;
  border: 1px solid #d0d5da;
  border-radius: 4px;
  background: #f7f8fa;
  color: #57606a;
  font-family: inherit;
  font-size: 13px;
}
```

注意:`.editor-scroll-wrap` 已有 `position: relative`,提示层可绝对定位;当用户开始输入时 `isEditorEmpty` 变 false,提示自动消失。

- [ ] **Step 6: 运行回归 R3+R4,确认通过**

Run: `node frontend/tests/knowledge-regression.mjs`
Expected: R3 通过(空文档输入 / 弹面板,基线);R4 通过(切 tab 后 insert-card enabled)。

- [ ] **Step 7: 手动验证 Ctrl+/ 兜底(可选)**

Run: dev server 中打开知识模块 → 光标任意位置按 `Ctrl+/` → 确认插入面板弹出。
Expected: 面板弹出(引擎内置快捷键,不受本计划影响)。

- [ ] **Step 8: Commit**

```bash
git add frontend/src/views/KnowledgeBase.vue
git commit -m "feat: 编辑器注入后自动聚焦正文，空文档增加快捷插入引导提示"
```

---

### Task 6: 全量回归与收尾

**Files:** 无新增。

- [ ] **Step 1: 运行完整回归**

Run: `node frontend/tests/knowledge-regression.mjs`
Expected: R1–R4 全部通过。

- [ ] **Step 2: 运行前端类型检查与构建**

Run: `cd frontend && npx vue-tsc --noEmit`
Expected: 无类型错误。

- [ ] **Step 3: 运行 Go 侧既有测试(确认数据层无回归)**

Run: `go test ./...`
Expected: 全部通过。

- [ ] **Step 4: 提交收尾(若有遗留)**

```bash
git add -A
git commit -m "test: 知识模块编辑器稳定性回归脚本"
```

---

## 自检清单

- **需求覆盖:** bug2(空快照)→ Task 2;bug3(串号/重复 tab)→ Task 3+4;bug1 方案 B(聚焦 + 引导)→ Task 5;回归 → Task 1/6。
- **无占位符:** 每个任务含完整代码、运行命令与预期结果。
- **类型一致:** `isSwitching`/`switchSeq`/`isEditorEmpty` 在 KnowledgeBase.vue 内定义与使用一致;`loadDocContent` 返回类型保持 `Promise<KnowledgeDoc | null>`。
- **风险:** 自动聚焦可能轻微改变用户操作习惯(切 tab 后光标自动定位到正文首段),如不需要可在 Task 5 中仅保留"工具栏按钮状态刷新"而不移动光标;空文档提示层定位依赖 `.editor-scroll-wrap` 的 relative 定位(已确认)。
