# 知识模块左侧目录栏重构 — 设计文档

- 日期:2026-08-13
- 状态:已确认(用户确认 4 项决策点,待审阅本 spec)
- 相关材料:
  - `D:/Backup/Downloads/知识.html`(视觉样式参考,Design Language v1 一致)
  - `D:/Code/MyTest/知序PRD/godemo_design/zhixu-notes/需求说明-知识模块左侧目录栏交互.md`(交互逻辑说明)

## 1. 背景与目标

知识模块当前左侧目录栏(现有 `kb-sidebar`)实现较朴素:单一目录树、弹窗式新建/重命名、独立搜索结果列表、无账套隔离、无快捷访问、无回收站/已归档、无拖拽与键盘导航,删除为物理删除。

本次重构以参考 HTML 为视觉基准、以交互说明 MD 为行为规范,将左侧目录栏升级为完整的「账套隔离 + 目录树管理」交互体系,并补齐配套数据能力。右侧编辑器、顶部全局导航、大纲面板的交互不在本次范围,但回收站/已归档列表视图需要与现有文档 Tab 栏整合。

## 2. 范围

### 2.1 包含

- 账套切换 Tab(工作/学习/生活)
- 搜索框(树内过滤、命中高亮、自动展开、`Ctrl/Cmd+K`、`Enter` 行为)
- 排序按钮(默认顺序 ↔ 按名称)
- 新建分类 / 新建文档(根级按钮 + 右键新增,行内编辑)
- 快捷访问区(分组折叠、按账套隔离、点击定位、右键移除)
- 目录文档树(行点击、折叠箭头、右键菜单、行内编辑、HTML5 拖拽排序与移动)
- 底部回收站 / 已归档入口(数量徽标、与右侧视图联动)
- 右侧回收站 / 已归档列表视图(分页、搜索、多选、批量操作)
- 键盘交互与状态联动
- 配套数据层与 API 扩展

### 2.2 不包含

- 右侧富文本编辑器及其工具栏
- 顶部全局导航(56px 竖栏)
- 大纲面板(位置固定,不迁移)
- 全文检索功能(此前已移除,本次仅做目录树名称过滤)
- 移动端 / WebView2 之外的新载体

## 3. 已确认决策记录

| # | 决策点 | 结论 |
|---|---|---|
| 1 | 账套落地方式 | 知识表独立新增 `book` 字段(`work/study/life`),与日志模块 notebooks 解耦 |
| 2 | 存量数据归属 | 存量分类与文档统一迁移到 `work` 账套 |
| 3 | 删除语义 | 「删除」改为移入回收站(软删除),「彻底删除/清空」才物理删除;归档独立于回收站 |
| 4 | 文档默认排序 | 默认按手动顺序 `sort_order`(新建追加末尾、拖拽调整),不再按 `updated_at` 置顶 |

## 4. 数据层设计

### 4.1 表结构变更(migrate 增量)

**`knowledge_categories` 新增字段**

- `book TEXT NOT NULL DEFAULT 'work'` — 账套标识
- `deleted_at TEXT NULL` — 移入回收站时间;非空表示在回收站
- `archived_at TEXT NULL` — 归档时间;非空表示已归档
- 新增索引:`idx_knowledge_categories_book ON knowledge_categories(book, deleted_at)`

**`knowledge_documents` 新增字段**

- `book TEXT NOT NULL DEFAULT 'work'` — 账套标识(与所属分类保持一致)
- `deleted_at TEXT NULL` — 移入回收站时间
- `archived_at TEXT NULL` — 归档时间
- `sort_order INTEGER NOT NULL DEFAULT 0` — 同级手动排序
- 新增索引:`idx_knowledge_documents_book ON knowledge_documents(book, deleted_at)`

**新增表 `knowledge_quick_access`**

```sql
CREATE TABLE IF NOT EXISTS knowledge_quick_access (
  id TEXT PRIMARY KEY,
  book TEXT NOT NULL,
  doc_id TEXT NOT NULL REFERENCES knowledge_documents(id),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(book, doc_id)
);
CREATE INDEX IF NOT EXISTS idx_quick_access_book ON knowledge_quick_access(book);
```

### 4.2 数据语义与约束

- 每个分类/文档归属唯一账套 `book`;文档 `book` 必须与其 `category_id` 所属分类一致,由服务层强制。
- 「回收站」与「已归档」互斥:节点要么正常,要么在回收站,要么已归档;归档时若在回收站则先恢复。
- 分类删除(移入回收站)时,其全部后代分类与文档一并软删;恢复时整棵子树一并恢复;彻底删除时物理删除子树并清理 backlinks 与快照。
- 快捷访问仅指向正常状态(非回收站、非归档)的文档;节点被删除/归档时同步移除引用。
- 账套是强隔离维度:列表、搜索、快捷访问、回收站、已归档均按 `book` 过滤,跨账套移动不允许(移动仅限同账套内)。

### 4.3 数据迁移

- `migrate()` 中执行增量 `ALTER TABLE`(逐列检查存在性)与建表。
- 存量 `knowledge_categories` / `knowledge_documents` 数据 `book` 默认落为 `work`。
- 文档 `sort_order` 迁移:按 `(category_id, created_at ASC)` 生成连续序号,保证迁移后顺序接近历史创建顺序,而不是随机。
- 迁移不修改正文加密数据;`migrateTable("knowledge_documents")` 加密钩子保持不变。

## 5. 服务层 API 设计

统一前缀 `/api`,成功 `{data: ...}`,失败 `{error: {code, message}}`;所有 SQL 参数化。

### 5.1 目录与文档

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/knowledge/categories?book=work` | 按账套列出正常分类(不含回收站/归档) |
| POST | `/knowledge/categories` | 新建分类,body 含 `book`、`name`、`parentId`;自动计算 level 与 sort_order |
| PATCH | `/knowledge/categories/:id` | 重命名 / 改 `parentId`(拖拽移动) |
| DELETE | `/knowledge/categories/:id` | 移入回收站(级联子树) |
| GET | `/knowledge/documents?book=work` | 按账套列出正常文档(不含 content) |
| POST | `/knowledge/documents` | 新建文档,body 含 `book`、`categoryId`、`title` |
| PATCH | `/knowledge/documents/:id` | 重命名 / 改 `categoryId`(移动) |
| DELETE | `/knowledge/documents/:id` | 移入回收站 |

### 5.2 排序与移动

| 方法 | 路径 | 说明 |
|---|---|---|
| PATCH | `/knowledge/tree/order` | 提交同级节点顺序 `{book, parentId, ids: [...]}`,事务内重写 sort_order |

- 分类改父级复用 5.1 的 PATCH;服务层校验:目标父级不得为自身或自身后代、不得跨账套、层级上限沿用现有 3 层分类限制(level 1–3,`CreateKnowledgeCategory` 已有校验),文档位于分类之下。

### 5.3 回收站与归档

| 方法 | 路径 | 说明 |
|---|---|---|
| PATCH | `/knowledge/items/archive` | `{ids: [...], archived: true/false}` 归档 / 取消归档(分类级联子树) |
| POST | `/knowledge/trash/restore` | `{ids: [...]}` 从回收站恢复(子树一并恢复) |
| DELETE | `/knowledge/trash/items` | `{ids: [...]}` 彻底删除(子树一并物理删除) |
| DELETE | `/knowledge/trash/empty` | 清空当前账套回收站 |
| GET | `/knowledge/trash?book=work&page=1&pageSize=20&keyword=` | 回收站分页列表(名称模糊匹配,分类与文档混排) |
| GET | `/knowledge/archive?book=work&page=1&pageSize=20&keyword=` | 已归档分页列表 |
| GET | `/knowledge/summary?book=work` | 返回 `{trashCount, archiveCount}` 供底部徽标 |

### 5.4 快捷访问

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/knowledge/quick-access?book=work` | 快捷列表(含标题) |
| POST | `/knowledge/quick-access` | 添加 `{docId}`(同账套、正常状态、仅文档) |
| DELETE | `/knowledge/quick-access/:docId` | 移除 |

## 6. 前端设计

### 6.1 组件拆分(KnowledgeBase.vue 目前约 2594 行,必须拆分)

```
KnowledgeBase.vue            ── 页面骨架:Tab 栏 + Sidebar + 编辑器 + 大纲 + 特殊视图切换
├── KnowledgeSidebar.vue     ── 左侧 260px 目录栏(账套 Tab/搜索/排序/新建/快捷访问/树/底部入口)
│   ├── KnowledgeTree.vue    ── 递归树(节点行、折叠箭头、行内编辑、拖拽、右键触发)
│   └── KnowledgeQuickList.vue ── 快捷访问分组与列表
├── RecycleArchivePane.vue   ── 回收站/已归档列表视图(搜索/多选/批量/分页)
└── KnowledgeMoveModal.vue   ── 移动到弹窗(复用现有 a-tree 逻辑)
```

新建/重命名从现有弹窗(Modal)改为行内编辑;仅「移动到」「删除确认」「清空确认」保留弹窗。

### 6.2 Store 扩展(`stores/knowledge.ts`)

- 目录数据:按 `book` 分组缓存 `categoriesByBook` / `documentsByBook`,`treeData` 计算属性按当前账套生成。
- 账套状态:每账套独立记忆 `selectedId`、`searchText`、`expandedIds`、`sortMode`、`quickAccess`。
- 回收站/归档状态:`trashList`、`archiveList`、分页与选中集合、`trashCount` / `archiveCount`。
- 操作动作按上文 API 封装,错误统一向上抛给组件展示可读提示。

### 6.3 交互实现要点(按 MD 逐条落实)

- **账套切换**:切换前先提交行内编辑;保存当前账套状态 → 恢复目标账套状态 → 重渲染并聚焦选中项;快捷访问、回收站、已归档随账套切换。
- **搜索**:本地过滤树(不区分大小写),命中 `<mark>` 高亮;文件夹命中或含命中子项则自动展开;空搜索恢复完整树;`Enter` 选中/折叠首个可见节点;`Ctrl/Cmd+K` 聚焦并全选(经现有 `shortcut-manager`)。
- **排序**:`default`(sort_order)↔ `name`(名称拼音/字母递归排序),仅影响目录树显示,不落库;按钮 title 与激活态联动。
- **新建**:根级按钮与右键新增均创建草稿节点 → 行内编辑(聚焦全选)→ Enter/失焦提交、Esc 取消、空名移除草稿;新建前若在回收站/归档视图先退出该视图。
- **快捷访问**:分组头部折叠/展开(箭头 -90deg);点击定位(展开路径 → 选中 → 聚焦);节点已不存在时自动清理引用并刷新;右键「移除快捷访问」。
- **目录树**:
  - 行点击:分类切换展开/折叠,文档选中;选中后 `tabindex=0`、聚焦并滚入可视区。
  - 折叠箭头:仅含子项的分类显示,展开 90deg。
  - 右键菜单:目录(新增同级/子级目录、新增文档、重命名、归档、删除);文档(重命名、移动到、快捷访问切换、删除);先选中再弹菜单;越界自动收进可视区;点击外部关闭。
  - 行内编辑:Enter 提交、Esc 取消、失焦提交;空名时草稿移除、已存在节点保持原名。
  - 拖拽:HTML5 `draggable`,回收站/归档视图或行内编辑中禁用;落点文档 before/after、分类 before/inside/after;inside 禁止放入文档或自身后代;释放后提交排序/移动接口并重渲染、选中源节点。
- **回收站/归档**:
  - 底部入口显示数量徽标;回收站非空时徽标警示样式;入口选中态与右侧视图联动。
  - 点击后在 Tab 栏打开特殊 Tab(可与文档 Tab 并存多个),激活时右侧显示列表视图、编辑器/大纲隐藏;切换分页清空选中;每页 20 条。
  - 列表支持复选框、行点击选中、单行恢复/取消归档/彻底删除(二次确认)、搜索过滤、全选(当前页)、批量恢复/批量彻底删除、清空全部。
- **键盘**:树容器聚焦时 ArrowDown/Up 移动选中、Enter/Space 展开或选中、Esc 依次关闭行内编辑 → 右键菜单 → 聚焦搜索框。
- **状态联动**:所有破坏性/切换操作前先提交行内编辑;删除/归档同步移除快捷引用;徽标实时刷新。

### 6.4 视觉落实(Design Language v1)

- 完全复用现有 CSS 变量与 AntD 令牌(`style.css` / `antd-theme.ts`),不新增硬编码色值。
- 侧栏 260px(与设计规范、参考 HTML 一致);账套 Tab 复用日志模块 `ledger-tabs` 风格(下边框主色指示条)。
- 树行:圆角 md、hover 淡灰底、选中淡主色底 + 主色文字;左侧 3px 指示条按全局导航规范;行内编辑输入框主色边框 + 3px 光晕。
- 徽标:胶囊、10px、回收站警示态淡红底红字;右键菜单白底 + 边框 + shadow-2,危险项红字红底。
- 动效统一 140ms ease,尊重 `prefers-reduced-motion`;布局在最小窗口 820×600 回归。
- 空态:斜体灰字说明 + 对应新建快捷入口。

## 7. 错误处理与边界情况

- 所有写操作失败返回可读错误;前端错误提示可引导解决,不吞异常。
- 快速连续操作(连点新建/拖拽中切换账套)以"操作前提交/禁用"避免状态错乱。
- 拖拽目标为源节点后代或文档时禁止 inside;跨账套移动被服务层拒绝。
- 快捷访问指向已删除/归档节点:点击时自动清理;列表初始化时由后端只返回有效项。
- 搜索无结果、树为空、回收站/归档为空均有专属空态。
- 超长名称、深层级(超出 3 层分类上限)、超大列表分页均在边界测试覆盖。

## 8. 测试计划

### 8.1 后端(Go,沿用 `InitDBTest(t.TempDir())`)

- 迁移:旧库升级后字段默认值、存量数据归入 `work`、文档 sort_order 连续性。
- 账套隔离:跨账套列表互不可见;跨账套移动被拒。
- 回收站/归档:移入 → 恢复 → 彻底删除全链路;子树级联软删/恢复/物理删除;归档与回收站互斥。
- 排序与移动:同级重排事务;改父级校验(自身/后代/跨账套);文档 sort_order 追加与拖拽落点语义。
- 快捷访问:添加/移除/重复添加幂等;节点删除/归档后引用清理;仅文档可添加。
- 分页与搜索:页码、关键字过滤、空数据返回空数组。

### 8.2 前端(Playwright 截图脚本,放 `frontend/`)

- 主流程:切换账套、搜索高亮与自动展开、行内编辑新建/重命名、快捷访问定位、拖拽排序、回收站分页与批量操作。
- 边界:空树、搜索无结果、超长名称、820×600 最小窗口、快速连续操作。
- 命名沿用 `verify-*` / `*-report.json`,截图不提交。

## 9. 交付与验证

- 至少两轮自测:第一轮正向闭环,第二轮边界与异常。
- 涉及启动开发服务器/无头浏览器截图等验证操作前,按协作规范先询问用户。
- 打包命令不变:`cd frontend && npm run build` + `go build -ldflags "-H windowsgui -s -w" -o build/bin/知序.exe .`。
- Changelog:`refactor: 知识模块左侧目录栏重构——账套隔离、快捷访问、拖拽排序、回收站/已归档` → 「重构:知识模块左侧目录栏,新增账套切换、快捷访问、拖拽排序与回收站/已归档」。

## 10. 实施顺序建议

1. 数据层:migrate 字段与建表、存量迁移 → 后端 CRUD/回收站/归档/排序/快捷 API → Go 测试
2. 前端 store 扩展与组件拆分
3. 目录树交互(行内编辑、右键、拖拽、键盘)
4. 搜索、排序、快捷访问
5. 回收站/已归档视图与 Tab 栏整合
6. 视觉对齐与最小窗口回归、两轮自测

> 注:正式实现前将基于本 spec 输出 writing-plans 实现计划,再进入编码。
