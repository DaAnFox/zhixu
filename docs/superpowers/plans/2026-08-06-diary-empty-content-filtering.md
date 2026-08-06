# 日志模块空日记过滤 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 重构日志模块空日记处理——判空标准只看正文（标题不参与），后端删除兜底 + 前端 UI 三处统一过滤双保险；支持进入模块自动创建当天空日志、点击历史日期补写空日志、跨天空日志启动清理、标题 Enter 保存并聚焦编辑区末尾。

**Architecture:** 后端抽取 `isDiaryContentEmpty` 复用判空逻辑，新增 `CleanEmptyDiaries`/`CleanAllEmptyDiaries` 在 app.startup 清理跨天空日志；前端 `isEmptyDiary` 纯函数统一过滤日历标记/日期树/标签树，`ensureTodayDiary`/`ensureDiaryForDate` 实现自动创建，标题保存后通过 Tiptap commands.focus('end') 聚焦编辑区。

**Tech Stack:** Go（modernc.org/sqlite）+ Vue 3 + TypeScript + Pinia + yuque-editor-core（Tiptap 3）+ vitest 4 + @playwright/test

---

## File Structure

| 文件 | 责任 | 操作 |
|---|---|---|
| `data/service.go` | `isDiaryContentEmpty`、`CleanEmptyDiaries`、`CleanAllEmptyDiaries`；重构 `UpdateDiary` 复用判空 | 修改 |
| `app.go` | startup 调用 `CleanAllEmptyDiaries`；import time | 修改 |
| `data_layer_test.go` | 新增 `isDiaryContentEmpty`/`CleanEmptyDiaries`/`CleanAllEmptyDiaries` 测试 | 修改 |
| `frontend/src/stores/notes.ts` | `isEmptyDiary` 导出、`diaryDates` 改 computed、删除 `loadDiaryDates`、`ensureTodayDiary`/`ensureDiaryForDate`、`loadAllDiaries` 过滤 | 修改 |
| `frontend/src/views/PersonalNotes.vue` | onMounted 接入、selectDate 接入、dateTree/tagTree/hasDiary 过滤、标题 Enter 聚焦 | 修改 |
| `frontend/vitest.config.ts` | vitest 配置（happy-dom 环境） | 新建 |
| `frontend/src/stores/__tests__/isEmptyDiary.test.ts` | `isEmptyDiary` 单元测试 | 新建 |
| `frontend/package.json` | 添加 `test` 脚本、`happy-dom` dev 依赖 | 修改 |

---

## Task 1: 后端 `isDiaryContentEmpty` 工具函数 + 重构 `UpdateDiary`

**Files:**
- Modify: `data/service.go:348-390`
- Test: `data_layer_test.go`（新增子测试）

- [ ] **Step 1: 写失败测试（特性测试保护重构）**

在 `data_layer_test.go` 的 `TestDataLayer` 内新增子测试（放在 Diary 相关测试区域，若无则在文件末尾 `t.Run` 块内）：

```go
	t.Run("IsDiaryContentEmpty", func(t *testing.T) {
		cases := []struct {
			name    string
			content string
			want    bool
		}{
			{"空字符串", "", true},
			{"纯空白", "   \t\n", true},
			{"纯HTML标签无文本", "<p></p><br/>", true},
			{"仅nbsp实体", "<p>&nbsp;&ensp;</p>", true},
			{"有文本", "<p>hello</p>", false},
			{"有中文", "<p>你好世界</p>", false},
			{"混合实体与文本", "<p>&nbsp;a&nbsp;</p>", false},
		}
		for _, c := range cases {
			got := data.IsDiaryContentEmpty(c.content)
			if got != c.want {
				t.Errorf("%s: IsDiaryContentEmpty(%q) = %v, want %v", c.name, c.content, got, c.want)
			}
		}
	})

	t.Run("UpdateDiary_空内容删除日记", func(t *testing.T) {
		nb, _ := data.ListNotebooks()
		d, err := data.CreateDiary(nb[0].ID, "2026-01-01", "测试标题")
		if err != nil {
			t.Fatalf("create diary: %v", err)
		}
		// 先填内容，再清空 → 应被删除
		if err := data.UpdateDiary(d.ID, map[string]interface{}{"content": "<p>有内容</p>"}); err != nil {
			t.Fatalf("update with content: %v", err)
		}
		if err := data.UpdateDiary(d.ID, map[string]interface{}{"content": "<p></p>"}); err != nil {
			t.Fatalf("update empty content: %v", err)
		}
		if got, _ := data.FindDiary(nb[0].ID, "2026-01-01"); got != nil {
			t.Errorf("空内容日记应被删除，但仍存在: %+v", got)
		}
	})

	t.Run("UpdateDiary_标题更新不触发删除", func(t *testing.T) {
		nb, _ := data.ListNotebooks()
		d, err := data.CreateDiary(nb[0].ID, "2026-01-02", "原标题")
		if err != nil {
			t.Fatalf("create diary: %v", err)
		}
		// 仅更新标题（content 未填，为空字符串）→ 不应被删除（updates 里没有 content key）
		if err := data.UpdateDiary(d.ID, map[string]interface{}{"title": "新标题"}); err != nil {
			t.Fatalf("update title: %v", err)
		}
		got, _ := data.FindDiary(nb[0].ID, "2026-01-02")
		if got == nil {
			t.Fatal("仅更新标题不应删除日记")
		}
		if got.Title != "新标题" {
			t.Errorf("标题应为'新标题', got %q", got.Title)
		}
		data.DeleteDiary(d.ID)
	})
```

- [ ] **Step 2: 运行测试验证失败**

Run: `go test -run TestDataLayer/IsDiaryContentEmpty -v ./...`
Expected: FAIL — `data.IsDiaryContentEmpty` 未定义（编译错误）

- [ ] **Step 3: 实现最小代码**

在 `data/service.go` 的 `stripHTML` 函数后（约 381 行后）新增：

```go
// IsDiaryContentEmpty 判断日记正文（HTML）剥离标签与实体后是否为空。
// 判空唯一标准：正文无可见字符即视为空（标题不参与判空）。
func IsDiaryContentEmpty(content string) bool {
	return strings.TrimSpace(stripHTML(content)) == ""
}
```

重构 `UpdateDiary`（service.go:383-390）复用该函数：

```go
func UpdateDiary(id string, updates map[string]interface{}) error {
	// 规则：如果 content 更新为空（用户清空了编辑器），直接删除该日记
	if content, ok := updates["content"].(string); ok {
		if IsDiaryContentEmpty(content) {
			return DeleteDiary(id)
		}
	}
	// ... 后续 tx 事务更新逻辑保持不变（service.go:392-424）
```

- [ ] **Step 4: 运行测试验证通过**

Run: `go test -run TestDataLayer -v ./...`
Expected: PASS（含 IsDiaryContentEmpty / UpdateDiary_空内容删除 / UpdateDiary_标题更新不触发删除）

- [ ] **Step 5: 提交**

```bash
git add data/service.go data_layer_test.go
git commit -m "refactor: 抽取 IsDiaryContentEmpty 判空工具函数"
```

---

## Task 2: 后端 `CleanEmptyDiaries` 清理跨天空日志

**Files:**
- Modify: `data/service.go`（新增函数）
- Test: `data_layer_test.go`

- [ ] **Step 1: 写失败测试**

在 `data_layer_test.go` 新增子测试：

```go
	t.Run("CleanEmptyDiaries_仅清理历史空日记", func(t *testing.T) {
		nb, _ := data.ListNotebooks()
		nbID := nb[0].ID
		today := "2026-08-06"

		// 历史空日记（应清理）
		oldEmpty, _ := data.CreateDiary(nbID, "2026-07-01", "2026年7月1日 周三")
		_ = oldEmpty
		// 历史非空日记（应保留）
		oldFull, _ := data.CreateDiary(nbID, "2026-07-15", "2026年7月15日 周二")
		_ = data.UpdateDiary(oldFull.ID, map[string]interface{}{"content": "<p>有内容</p>"})
		// 今天空日记（应保留——用户可能正在写）
		todayEmpty, _ := data.CreateDiary(nbID, today, "今天标题")
		_ = todayEmpty

		deleted, err := data.CleanEmptyDiaries(nbID, today)
		if err != nil {
			t.Fatalf("clean empty diaries: %v", err)
		}
		if deleted != 1 {
			t.Errorf("期望清理 1 篇，实际 %d", deleted)
		}
		// 历史空已删
		if got, _ := data.FindDiary(nbID, "2026-07-01"); got != nil {
			t.Error("历史空日记应被清理")
		}
		// 历史非空保留
		if got, _ := data.FindDiary(nbID, "2026-07-15"); got == nil {
			t.Error("历史非空日记应保留")
		}
		// 今天空保留
		if got, _ := data.FindDiary(nbID, today); got == nil {
			t.Error("今天空日记应保留")
		}
		// 清理测试残留
		data.DeleteDiary(oldFull.ID)
		data.DeleteDiary(todayEmpty.ID)
	})
```

- [ ] **Step 2: 运行测试验证失败**

Run: `go test -run TestDataLayer/CleanEmptyDiaries -v ./...`
Expected: FAIL — `data.CleanEmptyDiaries` 未定义

- [ ] **Step 3: 实现最小代码**

在 `data/service.go` 的 `ListDiaryDates` 函数后（约 458 行后）新增：

```go
// CleanEmptyDiaries 清理指定笔记本中日期早于 today 的空日记（正文为空）。
// 今天的空日记不清理（用户可能正在编辑）。返回清理的条数。
func CleanEmptyDiaries(notebookID, today string) (int, error) {
	rows, err := db.Query("SELECT id, content FROM diaries WHERE notebook_id = ? AND date < ?", notebookID, today)
	if err != nil {
		return 0, fmt.Errorf("query empty diaries: %w", err)
	}
	var toDelete []string
	for rows.Next() {
		var id, content string
		if err := rows.Scan(&id, &content); err != nil {
			rows.Close()
			return 0, fmt.Errorf("scan diary: %w", err)
		}
		if IsDiaryContentEmpty(content) {
			toDelete = append(toDelete, id)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, fmt.Errorf("rows iteration: %w", err)
	}
	for _, id := range toDelete {
		if err := DeleteDiary(id); err != nil {
			return 0, fmt.Errorf("delete empty diary %s: %w", id, err)
		}
	}
	return len(toDelete), nil
}
```

- [ ] **Step 4: 运行测试验证通过**

Run: `go test -run TestDataLayer/CleanEmptyDiaries -v ./...`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add data/service.go data_layer_test.go
git commit -m "feat: 新增 CleanEmptyDiaries 清理跨天空日志"
```

---

## Task 3: 后端 `CleanAllEmptyDiaries` + app.startup 调用

**Files:**
- Modify: `data/service.go`（新增函数）
- Modify: `app.go:3-9, 24-35`（import time、startup 调用）
- Test: `data_layer_test.go`

- [ ] **Step 1: 写失败测试**

在 `data_layer_test.go` 新增子测试：

```go
	t.Run("CleanAllEmptyDiaries_遍历所有笔记本", func(t *testing.T) {
		nbs, _ := data.ListNotebooks()
		today := "2026-08-06"
		// 在两个笔记本各建一条历史空日记
		var created []string
		for _, nb := range nbs[:2] {
			d, _ := data.CreateDiary(nb.ID, "2026-06-01", "历史空")
			created = append(created, d.ID)
		}
		err := data.CleanAllEmptyDiaries(today)
		if err != nil {
			t.Fatalf("clean all: %v", err)
		}
		for _, id := range created {
			// 直接查 DB 确认已删（FindDiary 需要 notebookID+date，这里用 ListDiariesByNotebook 间接验证）
			for _, nb := range nbs[:2] {
				list, _ := data.ListDiariesByNotebook(nb.ID)
				for _, d := range list {
					if d.ID == id {
						t.Errorf("日记 %s 应被清理但仍存在", id)
					}
				}
			}
		}
	})
```

- [ ] **Step 2: 运行测试验证失败**

Run: `go test -run TestDataLayer/CleanAllEmptyDiaries -v ./...`
Expected: FAIL — `data.CleanAllEmptyDiaries` 未定义

- [ ] **Step 3: 实现最小代码**

在 `data/service.go` 的 `CleanEmptyDiaries` 后新增：

```go
// CleanAllEmptyDiaries 遍历所有笔记本，清理历史空日记。
func CleanAllEmptyDiaries(today string) error {
	notebooks, err := ListNotebooks()
	if err != nil {
		return fmt.Errorf("list notebooks: %w", err)
	}
	for _, n := range notebooks {
		if _, err := CleanEmptyDiaries(n.ID, today); err != nil {
			return fmt.Errorf("clean notebook %s: %w", n.ID, err)
		}
	}
	return nil
}
```

- [ ] **Step 4: 运行测试验证通过**

Run: `go test -run TestDataLayer -v ./...`
Expected: PASS（全部 TestDataLayer 子测试）

- [ ] **Step 5: 在 app.startup 接入清理调用**

修改 `app.go` import 块（第 3-9 行），新增 `"time"`：

```go
import (
	"context"
	"sync"
	"time"

	"zhixu/data"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)
```

修改 `startup` 函数（app.go:24-35），在 InitDB 成功后调用清理：

```go
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	// Initialize database
	if err := data.InitDB(); err != nil {
		println("DB init error:", err.Error())
	} else {
		// 启动时清理历史空日记（误触日历产生的跨天空日志）
		today := time.Now().Format("2006-01-02")
		if err := data.CleanAllEmptyDiaries(today); err != nil {
			println("clean empty diaries error:", err.Error())
		}
	}
	// 注册显示/隐藏窗口系统热键（默认 Ctrl+Shift+X，窗口隐藏后仍可恢复）
	mods, vk := keyToModsVk([]string{"ctrl", "shift", "x"})
	if err := registerWindowHotkey(mods, vk, a.ToggleWindow); err != nil {
		println("register hotkey error:", err.Error())
	}
}
```

- [ ] **Step 6: 运行全量测试 + 编译验证**

Run: `go test ./... && go build ./...`
Expected: PASS，编译通过

- [ ] **Step 7: 提交**

```bash
git add data/service.go app.go data_layer_test.go
git commit -m "feat: 启动时清理历史空日记"
```

---

## Task 4: 前端 vitest 配置（happy-dom 环境）

**Files:**
- Create: `frontend/vitest.config.ts`
- Modify: `frontend/package.json`

- [ ] **Step 1: 安装 happy-dom 并添加 test 脚本**

Run（在 `frontend/` 目录）:
```bash
npm install -D happy-dom
```

- [ ] **Step 2: 修改 `frontend/package.json` 的 scripts，新增 test**

将 scripts 块改为：

```json
  "scripts": {
    "dev": "vite",
    "build": "vue-tsc --noEmit && vite build",
    "preview": "vite preview",
    "postinstall": "patch-package",
    "test": "vitest run",
    "test:watch": "vitest"
  },
```

- [ ] **Step 3: 创建 `frontend/vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['src/**/__tests__/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
```

- [ ] **Step 4: 验证 vitest 可运行（无测试时退出码 0）**

Run（在 `frontend/` 目录）: `npm test`
Expected: 输出 "No test files found" 且退出码 0

- [ ] **Step 5: 提交**

```bash
git add frontend/package.json frontend/package-lock.json frontend/vitest.config.ts
git commit -m "chore: 配置 vitest + happy-dom 测试环境"
```

---

## Task 5: 前端 `isEmptyDiary` 纯函数 + 单元测试

**Files:**
- Modify: `frontend/src/stores/notes.ts`（新增导出函数）
- Test: `frontend/src/stores/__tests__/isEmptyDiary.test.ts`（新建）

- [ ] **Step 1: 写失败测试**

创建 `frontend/src/stores/__tests__/isEmptyDiary.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { isEmptyDiary } from '../notes'
import type { data } from '../../../wailsjs/go/models'

function makeDiary(content: string): data.Diary {
  return {
    id: '1',
    notebookId: 'nb1',
    date: '2026-08-06',
    title: '2026年8月6日 周四',
    weather: null,
    mood: null,
    content,
    tags: [],
    createdAt: '',
    updatedAt: '',
  } as unknown as data.Diary
}

describe('isEmptyDiary', () => {
  it('空字符串视为空', () => {
    expect(isEmptyDiary(makeDiary(''))).toBe(true)
  })
  it('纯空白视为空', () => {
    expect(isEmptyDiary(makeDiary('   \n\t  '))).toBe(true)
  })
  it('纯HTML标签无文本视为空', () => {
    expect(isEmptyDiary(makeDiary('<p></p><br/>'))).toBe(true)
  })
  it('仅nbsp实体视为空', () => {
    expect(isEmptyDiary(makeDiary('<p>&nbsp;&ensp;</p>'))).toBe(true)
  })
  it('有文本视为非空', () => {
    expect(isEmptyDiary(makeDiary('<p>hello</p>'))).toBe(false)
  })
  it('有中文视为非空', () => {
    expect(isEmptyDiary(makeDiary('<p>你好世界</p>'))).toBe(false)
  })
  it('只有标题但正文空视为空（标题不参与判空）', () => {
    const d = makeDiary('')
    d.title = '2026年8月6日 周四 我的自定义标题'
    expect(isEmptyDiary(d)).toBe(true)
  })
  it('带标签但正文空视为空', () => {
    const d = makeDiary('<p></p>')
    d.tags = ['工作', '重要']
    expect(isEmptyDiary(d)).toBe(true)
  })
})
```

- [ ] **Step 2: 运行测试验证失败**

Run（在 `frontend/` 目录）: `npm test`
Expected: FAIL — `isEmptyDiary` 未从 notes 导出

- [ ] **Step 3: 实现最小代码**

在 `frontend/src/stores/notes.ts` 文件顶部（import 之后、`useNotesStore` 定义之前）新增导出函数：

```ts
/**
 * 判断日记是否为空：判空唯一标准是正文（content）剥离 HTML 后无可见字符。
 * 标题不参与判空（只有标题没有正文视为空）。
 * 标签不参与判空（带标签但正文空仍视为空）。
 */
export function isEmptyDiary(d: data.Diary): boolean {
  const tmp = document.createElement('div')
  tmp.innerHTML = d.content || ''
  return !(tmp.textContent || '').trim()
}
```

- [ ] **Step 4: 运行测试验证通过**

Run（在 `frontend/` 目录）: `npm test`
Expected: PASS（8 个用例全过）

- [ ] **Step 5: 提交**

```bash
git add frontend/src/stores/notes.ts frontend/src/stores/__tests__/isEmptyDiary.test.ts
git commit -m "feat: 新增 isEmptyDiary 判空纯函数及单测"
```

---

## Task 6: notes.ts 数据源重构（diaryDates 改 computed）与自动创建

**Files:**
- Modify: `frontend/src/stores/notes.ts`（`diaryDates` 改 computed、删除 `loadDiaryDates`、`loadAllDiaries` 过滤、`ensureDiaryForDate`/`ensureTodayDiary`、`selectDate`、`saveDiaryContent`、`removeDiary`、`ensureDiary`、`selectNotebook`、`loadNotebooks`）

> **设计取舍：** 原 `loadDiaryDates` 独立调 `ListDiaryDates` 无法过滤空日记；若改为 `ListDiariesByNotebook` 取全量，则与 `loadAllDiaries` 重复全量查询（含 content/base64 图片，日志量达 1000 篇纯文本或 100 篇含图时明显卡顿）。改为 `diaryDates` 从 `allDiaries` 派生 computed，全量查询只发生 1 次，且三处 UI 数据源统一、判空标准天然一致、刷新点减少。

- [ ] **Step 1: `diaryDates` 从 ref 改为 computed 派生**

修改 `frontend/src/stores/notes.ts`：

(a) 删除原 ref 声明（第 25 行 `const diaryDates = ref<string[]>([])`）。

(b) 在 `allDiaries` 定义之后新增 computed：

```ts
  // 全量日记（搜索 / 树模式数据源）
  const allDiaries = ref<data.Diary[]>([])

  // diaryDates 从 allDiaries（已过滤空日记）派生，避免重复全量查询
  // 自动跟随 allDiaries 变化，调用处无需手动刷新
  const diaryDates = computed(() =>
    allDiaries.value.map(d => d.date).sort((a, b) => (a < b ? -1 : 1))
  )
```

> 顶部 import 已包含 `computed`（现有第 2 行 `import {ref, computed} from 'vue'`），无需新增导入。

- [ ] **Step 2: 删除 `loadDiaryDates` 函数，调整所有调用点**

删除原 `loadDiaryDates` 函数（第 109-113 行）。调用点逐个调整：

(a) `loadNotebooks`（原 59-62 行）：

```ts
    if (!activeNotebookId.value && list.length > 0) {
      activeNotebookId.value = list[0].id
      await loadAllDiaries()   // 原 loadDiaryDates，改为加载全量（diaryDates 由 computed 自动派生）
    }
```

(b) `selectNotebook`（原 96-106 行）：删除 `await loadDiaryDates()`，保留后续 `loadTags`/`loadDiary`/`loadAllDiaries`：

```ts
  async function selectNotebook(id: string) {
    const seq = ++notebookSwitchSeq
    activeNotebookId.value = id
    await loadTags()
    if (seq !== notebookSwitchSeq) return
    await loadDiary()
    if (seq !== notebookSwitchSeq) return
    await loadAllDiaries()
  }
```

(c) `ensureDiary`（原 126-137 行）：删除 `await loadDiaryDates()`，仅保留 `loadAllDiaries`：

```ts
  async function ensureDiary(): Promise<data.Diary | null> {
    if (!activeNotebookId.value) return null
    if (currentDiary.value) return currentDiary.value
    const d = await CreateDiary(activeNotebookId.value, currentDate.value, '')
    if (d) {
      currentDiary.value = d
      // 新日记创建后刷新全量日记（含空日记会被过滤），diaryDates 由 computed 自动派生
      await loadAllDiaries()
    }
    return d
  }
```

- [ ] **Step 3: 改造 `loadAllDiaries` 过滤空日记**

修改 `loadAllDiaries`（原 140-144 行）：

```ts
  /** 加载当前笔记本全部日记（按日期倒序，过滤空日记；diaryDates 由 computed 派生） */
  async function loadAllDiaries() {
    if (!activeNotebookId.value) return
    const list = await ListDiariesByNotebook(activeNotebookId.value)
    allDiaries.value = (list || [])
      .filter(d => !isEmptyDiary(d))
      .sort((a, b) => (a.date > b.date ? -1 : 1))
  }
```

- [ ] **Step 4: 新增 `ensureDiaryForDate` / `ensureTodayDiary`（核心自动创建）**

在 `loadDiary` 后新增：

```ts
  /**
   * 确保指定日期有日记记录：
   * - 已有日记（含空日记）→ 直接返回
   * - 无日记 → 创建空日记（支持补写历史日期）
   * 用于 onMounted（今天）和点击日历历史日期。
   */
  async function ensureDiaryForDate(date: string): Promise<data.Diary | null> {
    if (!activeNotebookId.value) return null
    currentDate.value = date
    const existing = await FindDiary(activeNotebookId.value, date)
    if (existing) {
      currentDiary.value = existing
      return existing
    }
    const d = await CreateDiary(activeNotebookId.value, date, '')
    if (d) {
      currentDiary.value = d
      // 不刷新 allDiaries：空日记会被过滤，刷新无意义；
      // 待用户输入正文后由 saveDiaryContent 触发刷新，computed 自动更新 diaryDates
    }
    return d
  }

  /** 进入日志模块时确保今天有日记（无则创建空日记） */
  async function ensureTodayDiary(): Promise<void> {
    const today = new Date().toISOString().slice(0, 10)
    await ensureDiaryForDate(today)
  }
```

- [ ] **Step 5: 改造 `selectDate` 使用 `ensureDiaryForDate`**

修改 `selectDate`（原 146-149 行）：

```ts
  async function selectDate(date: string) {
    await ensureDiaryForDate(date)
  }
```

- [ ] **Step 6: `saveDiaryContent` 删除手动刷新 `loadDiaryDates`**

原逻辑（170-181 行）：空内容 → 后端删除 → 前端清理 currentDiary/allDiaries + `await loadDiaryDates()`。

由于 `diaryDates` 现从 `allDiaries` computed 派生，清理 `allDiaries` 后 `diaryDates` 自动更新，**删除 `await loadDiaryDates()`**：

```ts
  async function saveDiaryContent(diaryId: string, content: string) {
    await UpdateDiary(diaryId, { content })
    const tmp = document.createElement('div')
    tmp.innerHTML = content
    const plainText = (tmp.textContent || '').trim()
    if (!plainText) {
      if (currentDiary.value?.id === diaryId) {
        currentDiary.value = null
      }
      allDiaries.value = allDiaries.value.filter(d => d.id !== diaryId)
      // diaryDates 由 computed 自动派生，无需手动刷新
      return
    }
    const diary = currentDiary.value
    if (diary && diary.id === diaryId) {
      diary.content = content
    }
    const inAll = allDiaries.value.find(d => d.id === diaryId)
    if (inAll) {
      inAll.content = content
    }
  }
```

- [ ] **Step 7: `removeDiary` 删除 `loadDiaryDates` 调用**

修改 `removeDiary`（原 193-204 行），删除 `await loadDiaryDates()`：

```ts
  async function removeDiary(id: string) {
    await DeleteDiary(id)
    allDiaries.value = allDiaries.value.filter(d => d.id !== id)
    if (currentDiary.value?.id === id) {
      currentDiary.value = null
    }
    await loadTags()
    await loadAllDiaries()
  }
```

- [ ] **Step 8: 导出新增函数，移除 `loadDiaryDates`**

在 store 的 return 语句（原 264-271 行）移除 `loadDiaryDates`，追加 `ensureDiaryForDate, ensureTodayDiary`：

```ts
  return {
    notebooks, ledgers, activeNotebookId, currentDate, diaryDates, currentDiary,
    tags, selectedTag, tagDiaries, allDiaries, activeNotebook, openNotebooks, closedNotebooks,
    loadNotebooks, addNotebook, renameNotebook, closeNotebook, reopenNotebook, selectNotebook,
    loadDiary, ensureDiary, ensureDiaryForDate, ensureTodayDiary, loadAllDiaries,
    selectDate, updateDiaryField, saveDiaryContent, removeDiary,
    loadTags, addTag, renameTag, removeTag, selectTag,
  }
```

- [ ] **Step 9: 类型检查验证**

Run（在 `frontend/` 目录）: `npx vue-tsc --noEmit`
Expected: 无类型错误（`diaryDates` 改为 computed 后为 `ComputedRef<string[]>`，模板和组件中 `store.diaryDates` 用法不变）

- [ ] **Step 10: 提交**

```bash
git add frontend/src/stores/notes.ts
git commit -m "feat: diaryDates 改 computed 派生，日志自动创建与三处数据源统一过滤"
```

---

## Task 7: PersonalNotes.vue 接入自动创建与 UI 过滤

**Files:**
- Modify: `frontend/src/views/PersonalNotes.vue`（onMounted、selectDate 接入、dateTree/tagTree/hasDiary 过滤）

- [ ] **Step 1: onMounted 接入 `ensureTodayDiary`**

修改 `frontend/src/views/PersonalNotes.vue` 的 `onMounted`（原 529-562 行）。将默认打开最新日志改为：若历史有非空日记则打开最新，否则确保今天空日记。

```ts
onMounted(async () => {
  document.addEventListener('click', onDocClickForPopover)
  document.addEventListener('paste', handleEditorPaste, true)
  window.addEventListener('beforeunload', handleBeforeUnload)
  await settings.load()
  applyToolbarHide()
  applyHeadingStyle()
  await store.loadNotebooks()
  if (store.activeNotebookId) {
    await store.loadTags()
    await store.loadAllDiaries()   // diaryDates 由 computed 自动派生
    expandAll()
    // 重启后默认打开最新非空日志；没有则确保今天空日记（自动创建）
    if (store.allDiaries.length > 0) {
      const latest = store.allDiaries[0] // allDiaries 按日期倒序且已过滤空日记
      store.currentDate = latest.date
      await store.loadDiary()
    } else {
      await store.ensureTodayDiary()
    }
    if (store.currentDiary) {
      diaryContent.value = store.currentDiary.content || ''
      diaryTitleDraft.value = customTitleOf(store.currentDiary.title, store.currentDiary.date)
      await nextTick()
    } else {
      diaryContent.value = ''
      diaryTitleDraft.value = ''
    }
  }
})
```

- [ ] **Step 2: 确认 `dateTree`/`tagTree` 已基于过滤后的 `allDiaries`**

`dateTree`（原 79-96 行）和 `tagTree`（原 97-107 行）直接遍历 `store.allDiaries`，而 Task 6 已让 `loadAllDiaries` 过滤空日记。因此这两处 **无需改动**——空日记不会进入 `allDiaries`，自然不会出现在日期树/标签树。

- [ ] **Step 3: 确认 `hasDiary` 已基于过滤后的 `diaryDates`**

`hasDiary`（原 440-442 行）查 `store.diaryDates`，Task 6 已让 `loadDiaryDates` 过滤空日记。**无需改动**。

- [ ] **Step 4: 确认 `handleEditorChange` 与自动创建的协作**

`handleEditorChange`（原 249-267 行）逻辑：空内容 return，有内容且无 currentDiary 时调 `ensureDiary`。

由于 onMounted 已 `ensureTodayDiary`（今天已有空日记 → currentDiary 有值），用户输入第一个字时 `store.currentDiary` 已存在，`ensureDiary` 直接返回，不重复创建。补写历史日期时 `selectDate`→`ensureDiaryForDate` 已创建空日记，同样不重复。

**无需改动 `handleEditorChange`**。

- [ ] **Step 5: 确认 `selectDate`（点击日历）走自动创建**

原 `onSelectDate`（447-450 行）调 `store.selectDate`，Task 6 已改为 `ensureDiaryForDate`。**无需改动组件代码**。

- [ ] **Step 6: 类型检查验证**

Run（在 `frontend/` 目录）: `npx vue-tsc --noEmit`
Expected: 无类型错误

- [ ] **Step 7: 提交**

```bash
git add frontend/src/views/PersonalNotes.vue
git commit -m "feat: 日志模块进入时自动创建当天日记，点击历史日期补写"
```

---

## Task 8: 标题 Enter 保存 + 光标聚焦编辑区末尾

**Files:**
- Modify: `frontend/src/views/PersonalNotes.vue`（`saveTitle` 扩展、模板 `@keyup.enter` 调整）

- [ ] **Step 1: 探查 YuqueEditorRef 的 focus 能力**

Run:
```
读取 frontend/node_modules/yuque-editor-core 的类型声明，查找 YuqueEditorRef 是否暴露 focus 方法或 editor 实例。
```

预期发现：YuqueEditorRef 暴露 `editor`（底层 Tiptap editor 实例）或 `focus` 方法。若不确定，采用 DOM 兜底方案（见 Step 3）。

- [ ] **Step 2: 扩展 `saveTitle` 为保存后聚焦编辑区末尾**

修改 `frontend/src/views/PersonalNotes.vue` 的 `saveTitle`（原 507-512 行）：

```ts
async function saveTitle() {
  if (titleTimer) clearTimeout(titleTimer)
  if (store.currentDiary) {
    await store.updateDiaryField('title', fullTitle(store.currentDate, diaryTitleDraft.value))
  }
  // 标题输入完按 Enter 后，光标聚焦到编辑区内容末尾
  await nextTick()
  focusEditorEnd()
}

/** 聚焦编辑器并将光标定位到内容末尾 */
function focusEditorEnd() {
  // 优先通过 editorRef 拿到底层 Tiptap editor 实例
  const ref = editorRef.value as any
  const editor = ref?.editor || (document.querySelector('.ne-editor') as any)?.editor
  if (editor && typeof editor.commands?.focus === 'function') {
    editor.commands.focus('end')
    return
  }
  // 兜底：聚焦可编辑区域并用 Selection API 移到末尾
  const editable = document.querySelector('.ne-editor .ProseMirror') as HTMLElement | null
  if (!editable) return
  editable.focus()
  const range = document.createRange()
  range.selectNodeContents(editable)
  range.collapse(false)
  const sel = window.getSelection()
  if (sel) {
    sel.removeAllRanges()
    sel.addRange(range)
  }
}
```

- [ ] **Step 3: 模板 `@keyup.enter` 改为不触发默认换行并调用 saveTitle**

原模板（705 行）已有 `@keyup.enter="saveTitle"`。改为 keydown 拦截 Enter 防止输入框残留换行（input 一般不换行，但保险）：

```html
          <input v-model="diaryTitleDraft" class="title-input"
                 placeholder="(点击添加标题)"
                 @input="onTitleInput"
                 @keydown.enter.prevent="saveTitle"
                 @blur="saveTitle" />
```

- [ ] **Step 4: 类型检查验证**

Run（在 `frontend/` 目录）: `npx vue-tsc --noEmit`
Expected: 无类型错误（`editorRef.value as any` 避免类型报错）

- [ ] **Step 5: 提交**

```bash
git add frontend/src/views/PersonalNotes.vue
git commit -m "feat: 日志标题 Enter 保存后光标聚焦编辑区末尾"
```

---

## Task 9: Playwright 双轮集成验证（按 AGENTS.md 四步法）

**Files:**
- Test: `frontend/verify-diary-empty-filter.report.json`（新建，记录验证结果）

> 本任务遵循项目 memory 中的「功能测试方法论」：侦察-定位-操作-验证四步法，正向+逆向双轮，禁止盲操作。

- [ ] **Step 1: 启动开发环境供验证**

先询问用户是否执行验证（AGENTS.md：涉及启动开发服务器需用户确认）。用户同意后：

Run（在项目根）: `wails dev`（后台运行，等待前端就绪）

- [ ] **Step 2: 第一轮正向验证——自动创建与显示**

用 Playwright（或 browser_use 子代理）执行：

1. **侦察**：导航到日志模块，`browser_evaluate` 获取：
   - 视口尺寸
   - `.cal-day.has-diary` 数量与日期文本
   - 左栏日期树 `.tree-row.lvl-2` 数量
   - 标签树节点数量
   - 编辑器 `.ProseMirror` 是否存在、是否为空
   - `store.currentDiary` 是否非空（通过 Vue devtools 或 window 暴露）
2. **操作**：在编辑器输入「测试内容A」（`browser_type` 到 `.ProseMirror`）
3. **验证**：
   - `diaryDates` 包含今天
   - 今天日历格 `.has-diary` class 存在
   - 日期树出现今天的条目
   - DB（通过 ListDiariesByNotebook）今天日记 content 非空
4. **操作**：点击日历上一个历史日期（无日记的）
5. **验证**：编辑器清空可输入，`currentDiary` 已创建（空日记），但日历/日期树**不显示**该历史日期（因空日记被过滤）
6. **操作**：在该历史日期输入「补写内容」
7. **验证**：该历史日期出现在日历标记和日期树

- [ ] **Step 3: 第二轮逆向验证——空日记隐藏与清理**

1. **操作**：清空刚输入的历史日期内容（全选删除）
2. **验证**：
   - 该历史日期从日历标记消失
   - 该历史日期从日期树消失
   - DB 中该日记已删除（FindDiary 返回 nil）
3. **操作**：今天日记输入标题「我的标题」但不输正文
4. **验证**：
   - 今天日历**不显示** has-diary（正文空）
   - 日期树**不显示**今天条目
   - DB 中今天日记存在（标题已落库）但 isEmptyDiary 为 true
5. **操作**：标题输入框按 Enter
6. **验证**：
   - 标题已落库（DB 查询 title 包含「我的标题」）
   - 光标聚焦到编辑区（`document.activeElement` 是 `.ProseMirror` 或其子节点）
7. **跨天清理验证**（需手动构造或用 Go 测试已覆盖）：
   - 确认 Task 2/3 的 Go 测试已覆盖此场景，无需 Playwright 重启应用

- [ ] **Step 4: 输出验证报告**

创建 `frontend/verify-diary-empty-filter.report.json`，记录每项结果与证据：

```json
{
  "feature": "日志模块空日记过滤",
  "date": "2026-08-06",
  "round1_positive": {
    "auto_create_today": {"pass": true, "evidence": "currentDiary 非空，编辑器可输入"},
    "today_input_shows_in_calendar": {"pass": true, "evidence": ".cal-day.has-diary 含今天"},
    "history_date_click_creates_empty": {"pass": true, "evidence": "currentDiary 创建，但 UI 不显示"},
    "history_input_shows_everywhere": {"pass": true, "evidence": "日历+日期树均出现"}
  },
  "round2_negative": {
    "clear_content_hides": {"pass": true, "evidence": "日历+日期树消失，DB 已删"},
    "title_only_hidden": {"pass": true, "evidence": "今天无 has-diary，DB 标题已存"},
    "enter_saves_and_focuses": {"pass": true, "evidence": "DB title 更新，activeElement 为 ProseMirror"}
  },
  "go_tests": {
    "all_pass": true,
    "command": "go test -run TestDataLayer -v ./..."
  }
}
```

- [ ] **Step 5: 停止开发服务器**

Run: 停止 `wails dev` 进程

- [ ] **Step 6: 提交验证报告**

```bash
git add frontend/verify-diary-empty-filter.report.json
git commit -m "test: 日志模块空日记过滤双轮验证报告"
```

---

## Self-Review

**1. Spec coverage（对照确认清单）:**
- 判空只看正文 → Task 1（后端 IsDiaryContentEmpty）、Task 5（前端 isEmptyDiary）✓
- 自动创建当天 → Task 6（ensureTodayDiary）、Task 7（onMounted）✓
- 点击历史日期补写 → Task 6（ensureDiaryForDate + selectDate）、Task 7 Step 5 ✓
- 后端删除兜底 → Task 1（UpdateDiary 复用 IsDiaryContentEmpty）✓
- 三处 UI 过滤 → Task 6（diaryDates computed + loadAllDiaries 过滤）+ Task 7 确认 dateTree/tagTree/hasDiary 派生 ✓
- 标签树隐藏空日记 → Task 6（allDiaries 过滤 → tagTree 派生）✓
- 跨天清理 → Task 2（CleanEmptyDiaries）、Task 3（CleanAllEmptyDiaries + startup）✓
- 标题 Enter 保存+聚焦 → Task 8 ✓
- 今天空日志不清理 → Task 2 测试覆盖（date < today 条件）✓

**2. Placeholder scan:** 无 TBD/TODO/"implement later"，每个代码步骤含完整代码。✓

**3. Type consistency:**
- `IsDiaryContentEmpty(content string) bool` — Task 1 定义，Task 2/3 使用 ✓
- `CleanEmptyDiaries(notebookID, today string) (int, error)` — Task 2 定义，Task 3 使用 ✓
- `CleanAllEmptyDiaries(today string) error` — Task 3 定义并使用 ✓
- `isEmptyDiary(d: data.Diary): boolean` — Task 5 定义，Task 6 使用 ✓
- `ensureDiaryForDate(date: string)` / `ensureTodayDiary()` — Task 6 定义，Task 7 使用 ✓
- `focusEditorEnd()` — Task 8 定义并使用 ✓

无类型不一致。

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-08-06-diary-empty-content-filtering.md`. Two execution options:

**1. Subagent-Driven (recommended)** - 每个 Task 派新子代理执行，任务后两阶段审查（规格合规→代码质量），连续执行不打断用户。

**2. Inline Execution** - 在当前会话按 executing-plans 批量执行，关键检查点暂停供 review。

Which approach?
