/**
 * 设置项 schema：驱动设置页动态渲染，后续新增模块设置只需在此扩展。
 * 每一项对应一种"开关列表"类设置（显隐控制）。
 */

export interface SwitchOption {
  /** 引擎配置名（过滤时使用） */
  name: string
  /** 界面显示名 */
  label: string
  /** 分组（可选，用于设置页内二次分组） */
  group?: string
}

export interface ToolbarOption extends SwitchOption {
  /** 隐藏该按钮用的 CSS 选择器（作用于引擎工具栏 DOM） */
  cssSelector: string
}

export interface SettingItem {
  /** 设置键，存储为 `<module>.<key>`，如 knowledge.slashHidden */
  key: string
  label: string
  description?: string
  /** 类型：switch-list 开关列表 / select 单选 / boolean 单开关 */
  type?: 'switch-list' | 'select' | 'boolean'
  options?: SwitchOption[]
  /** select 类型的可选项 */
  selectOptions?: { value: string; label: string }[]
  /** boolean 类型的默认值 */
  booleanDefault?: boolean
  /** select 类型的默认值（未配置时回退该项） */
  defaultValue?: string
}

export interface SettingSection {
  /** 模块标识：knowledge / diary / todo ... */
  module: string
  title: string
  items: SettingItem[]
}

/** 快捷键功能定义（应用层：可修改/新增/重置） */
export interface ShortcutFunction {
  id: string
  label: string
  /** 分组（快捷键表格内分组标题） */
  group: string
  /** 默认键位（Windows 修饰符: ctrl/alt/shift + 按键，如 ['ctrl','1']；无则 []） */
  defaultKeys: string[]
  /** 作用域：global 始终生效，module 仅对应模块激活时生效 */
  scope: 'global' | 'module'
  /** 模块标识（scope=module 时生效的模块） */
  module?: 'knowledge' | 'todo' | 'diary'
}

/** 全局快捷键 */
export const globalShortcuts: ShortcutFunction[] = [
  { id: 'switchTodo', label: '切换到待办', group: '模块切换', defaultKeys: ['ctrl', '1'], scope: 'global' },
  { id: 'switchDiary', label: '切换到日志', group: '模块切换', defaultKeys: ['ctrl', '2'], scope: 'global' },
  { id: 'switchKnowledge', label: '切换到知识', group: '模块切换', defaultKeys: ['ctrl', '3'], scope: 'global' },
  { id: 'switchSettings', label: '切换到设置', group: '模块切换', defaultKeys: ['ctrl', '4'], scope: 'global' },
  { id: 'toggleWindow', label: '显示/隐藏窗口', group: '窗口', defaultKeys: ['ctrl', 'shift', 'x'], scope: 'global' },
]

/** 知识模块快捷键 */
export const knowledgeShortcuts: ShortcutFunction[] = [
  { id: 'editorSelectAll', label: '编辑器全选', group: '基础编辑', defaultKeys: ['ctrl', 'a'], scope: 'module', module: 'knowledge' },
  { id: 'editorScrollEnd', label: '滚动到文档末尾', group: '基础编辑', defaultKeys: ['ctrl', 'end'], scope: 'module', module: 'knowledge' },
  // 字体颜色
  { id: 'colorDefault', label: '恢复正文字体默认色', group: '字体颜色', defaultKeys: ['alt', 'd'], scope: 'module', module: 'knowledge' },
  { id: 'colorRed', label: '字体颜色·红色', group: '字体颜色', defaultKeys: ['alt', 'r'], scope: 'module', module: 'knowledge' },
  { id: 'colorYellow', label: '字体颜色·黄色', group: '字体颜色', defaultKeys: ['alt', 'y'], scope: 'module', module: 'knowledge' },
  { id: 'colorGreen', label: '字体颜色·绿色', group: '字体颜色', defaultKeys: ['alt', 'g'], scope: 'module', module: 'knowledge' },
  { id: 'colorBlue', label: '字体颜色·蓝色', group: '字体颜色', defaultKeys: ['alt', 'b'], scope: 'module', module: 'knowledge' },
  { id: 'colorPurple', label: '字体颜色·紫色', group: '字体颜色', defaultKeys: ['alt', 'p'], scope: 'module', module: 'knowledge' },
  // 高亮背景色
  { id: 'highlightYellow', label: '高亮·黄色', group: '高亮颜色', defaultKeys: ['ctrl', 'alt', 'y'], scope: 'module', module: 'knowledge' },
  { id: 'highlightRed', label: '高亮·红色', group: '高亮颜色', defaultKeys: ['ctrl', 'alt', 'r'], scope: 'module', module: 'knowledge' },
  { id: 'highlightGreen', label: '高亮·绿色', group: '高亮颜色', defaultKeys: ['ctrl', 'alt', 'g'], scope: 'module', module: 'knowledge' },
  { id: 'highlightBlue', label: '高亮·蓝色', group: '高亮颜色', defaultKeys: ['ctrl', 'alt', 'b'], scope: 'module', module: 'knowledge' },
  { id: 'highlightPink', label: '高亮·粉色', group: '高亮颜色', defaultKeys: ['ctrl', 'alt', 'p'], scope: 'module', module: 'knowledge' },
]

/** 全部应用层快捷键（按模块分组展示，含预留功能位） */
export const shortcutSections: { module: string; title: string; shortcuts: ShortcutFunction[] }[] = [
  {
    module: 'global',
    title: '全局',
    shortcuts: globalShortcuts,
  },
  {
    module: 'todo',
    title: '待办',
    shortcuts: [
      { id: 'todoNew', label: '新建（预留）', group: '文档操作', defaultKeys: [], scope: 'module', module: 'todo' },
      { id: 'todoSave', label: '保存（预留）', group: '文档操作', defaultKeys: [], scope: 'module', module: 'todo' },
    ],
  },
  {
    module: 'diary',
    title: '日志',
    shortcuts: [
      { id: 'diaryNew', label: '新建（预留）', group: '文档操作', defaultKeys: [], scope: 'module', module: 'diary' },
      { id: 'diarySave', label: '保存（预留）', group: '文档操作', defaultKeys: [], scope: 'module', module: 'diary' },
    ],
  },
  {
    module: 'knowledge',
    title: '知识',
    shortcuts: [
      ...knowledgeShortcuts,
      { id: 'knowledgeNewDoc', label: '新建文档（预留）', group: '文档操作', defaultKeys: [], scope: 'module', module: 'knowledge' },
      { id: 'knowledgeSaveDoc', label: '保存文档（预留）', group: '文档操作', defaultKeys: [], scope: 'module', module: 'knowledge' },
    ],
  },
]

/** 设置页左侧树结构（层级参考主流软件设置：模块 → 设置分组） */
export interface SettingsTreeNode {
  id: string
  label: string
  /** 对应 settingSections 中某 item 的 key（组件/工具栏/排版等） */
  sectionKey?: string
  /** 该节点渲染的多个设置项 key（如"编辑器"分组） */
  items?: string[]
  /** 是否为快捷键分组 */
  shortcut?: boolean
  module?: string
}

export const settingsTree: { id: string; label: string; children: SettingsTreeNode[] }[] = [
  {
    id: 'global',
    label: '全局',
    children: [{ id: 'global.shortcut', label: '快捷键', module: 'global', shortcut: true }],
  },
  {
    id: 'todo',
    label: '待办',
    children: [{ id: 'todo.shortcut', label: '快捷键', module: 'todo', shortcut: true }],
  },
  {
    id: 'diary',
    label: '日志',
    children: [
      { id: 'diary.slash', label: 'slash 快捷插入组件', module: 'diary', sectionKey: 'slashHidden' },
      { id: 'diary.toolbar', label: '编辑器工具栏', module: 'diary', sectionKey: 'toolbarHidden' },
      { id: 'diary.editor', label: '编辑器', module: 'diary', items: ['darkMode', 'fontSizeScheme', 'fullscreen', 'floatToolbar'] },
      { id: 'diary.shortcut', label: '快捷键', module: 'diary', shortcut: true },
    ],
  },
  {
    id: 'knowledge',
    label: '知识',
    children: [
      { id: 'knowledge.slash', label: 'slash 快捷插入组件', module: 'knowledge', sectionKey: 'slashHidden' },
      { id: 'knowledge.toolbar', label: '编辑器工具栏', module: 'knowledge', sectionKey: 'toolbarHidden' },
      { id: 'knowledge.typography', label: '排版风格', module: 'knowledge', sectionKey: 'typography' },
      { id: 'knowledge.editor', label: '编辑器', module: 'knowledge', items: ['darkMode', 'fontSizeScheme', 'fullscreen', 'floatToolbar'] },
      { id: 'knowledge.shortcut', label: '快捷键', module: 'knowledge', shortcut: true },
    ],
  },
  { id: 'data', label: '数据管理', children: [] },
  { id: 'about', label: '关于', children: [] },
]

/** slash 快捷插入面板组件清单（取自引擎菜单项） */
export const slashComponentOptions: SwitchOption[] = [
  // 文本格式
  { name: 'p', label: '正文', group: '文本格式' },
  { name: 'h1', label: '标题 1', group: '文本格式' },
  { name: 'h2', label: '标题 2', group: '文本格式' },
  { name: 'h3', label: '标题 3', group: '文本格式' },
  { name: 'h4', label: '标题 4', group: '文本格式' },
  { name: 'h5', label: '标题 5', group: '文本格式' },
  { name: 'h6', label: '标题 6', group: '文本格式' },
  { name: 'unorderedList', label: '无序列表', group: '文本格式' },
  { name: 'orderedList', label: '有序列表', group: '文本格式' },
  { name: 'taskList', label: '任务列表', group: '文本格式' },
  { name: 'link', label: '链接', group: '文本格式' },
  { name: 'code', label: '行内代码', group: '文本格式' },
  // 内容组件
  { name: 'image', label: '图片', group: '内容组件' },
  { name: 'table', label: '表格', group: '内容组件' },
  { name: 'file', label: '文件', group: '内容组件' },
  { name: 'localFile', label: '本地文件', group: '内容组件' },
  { name: 'label', label: '标签', group: '内容组件' },
  { name: 'codeblock', label: '代码块', group: '内容组件' },
  { name: 'math', label: '公式', group: '内容组件' },
  // 布局样式
  { name: 'quote', label: '引用', group: '布局样式' },
  { name: 'hr', label: '分割线', group: '布局样式' },
  { name: 'alert', label: '告警提示框', group: '布局样式' },
  { name: 'columns', label: '分栏', group: '布局样式' },
  { name: 'columns2', label: '两栏', group: '布局样式' },
  { name: 'columns3', label: '三栏', group: '布局样式' },
  { name: 'columns4', label: '四栏', group: '布局样式' },
  { name: 'columns5', label: '五栏', group: '布局样式' },
  { name: 'columns6', label: '六栏', group: '布局样式' },
  { name: 'collapse', label: '折叠块', group: '布局样式' },
  // 媒体
  { name: 'video', label: '视频', group: '媒体' },
  { name: 'audio', label: '音频', group: '媒体' },
  // 工具
  { name: 'mention', label: '提及', group: '工具' },
  { name: 'calendar', label: '日历', group: '工具' },
  { name: 'dateCard', label: '日期卡片', group: '工具' },
  { name: 'vote', label: '投票', group: '工具' },
  { name: 'text-diagram', label: '文字图示', group: '工具' },
  { name: 'unicodeEmoji', label: '表情', group: '工具' },
  // 第三方嵌入
  { name: 'thirdparty', label: '第三方嵌入', group: '第三方嵌入' },
  { name: 'bilibili', label: '哔哩哔哩', group: '第三方嵌入' },
  { name: 'youku', label: '优酷', group: '第三方嵌入' },
  { name: 'music163', label: '网易云音乐', group: '第三方嵌入' },
  { name: 'figma', label: 'Figma', group: '第三方嵌入' },
  { name: 'processon', label: 'ProcessOn', group: '第三方嵌入' },
  { name: 'amap', label: '高德地图', group: '第三方嵌入' },
  { name: 'modao', label: '墨刀', group: '第三方嵌入' },
  { name: 'juejin', label: '掘金', group: '第三方嵌入' },
  { name: 'codepen', label: 'CodePen', group: '第三方嵌入' },
  { name: 'canva', label: 'Canva', group: '第三方嵌入' },
  { name: 'jinshuju', label: '金数据', group: '第三方嵌入' },
  { name: 'ali', label: '阿里', group: '第三方嵌入' },
  { name: 'taobao', label: '淘宝', group: '第三方嵌入' },
  { name: 'xiami', label: '虾米音乐', group: '第三方嵌入' },
  { name: 'yida', label: '易达', group: '第三方嵌入' },
  { name: 'everest', label: '珠峰', group: '第三方嵌入' },
  { name: 'dima', label: '低码平台', group: '第三方嵌入' },
  { name: 'dima-list', label: '低码列表', group: '第三方嵌入' },
  { name: 'nex', label: 'Nex', group: '第三方嵌入' },
  { name: 'IHorizon', label: 'IHorizon', group: '第三方嵌入' },
]

/** 知识模块编辑器工具栏按钮清单（cssSelector 用于按按钮特征隐藏，不依赖引擎 name 配置） */
export const toolbarOptions: ToolbarOption[] = [
  { name: 'insertCard', label: '插入卡片', group: '常用', cssSelector: '.ne-ui-toolbar-insert-card' },
  { name: 'undo', label: '撤销', group: '常用', cssSelector: 'button:has(.ne-icon-editor-undo)' },
  { name: 'redo', label: '重做', group: '常用', cssSelector: 'button:has(.ne-icon-editor-redo)' },
  { name: 'formatPainter', label: '格式刷', group: '常用', cssSelector: 'button:has(.ne-icon-editor-format-painter)' },
  { name: 'clearFormat', label: '清除格式', group: '常用', cssSelector: 'button:has(.ne-icon-editor-clear-format)' },
  { name: 'format', label: '标题/正文', group: '文字', cssSelector: '.ne-ui-toolbar-format' },
  { name: 'fontsize', label: '字号', group: '文字', cssSelector: '.ne-ui-toolbar-fontsize' },
  { name: 'bold', label: '加粗', group: '文字', cssSelector: 'button:has(.ne-icon-t-bold)' },
  { name: 'italic', label: '斜体', group: '文字', cssSelector: 'button:has(.ne-icon-t-italic)' },
  { name: 'strikethrough', label: '删除线', group: '文字', cssSelector: 'button:has(.ne-icon-t-strikethrough)' },
  { name: 'underline', label: '下划线', group: '文字', cssSelector: 'button:has(.ne-icon-t-underline)' },
  { name: 'moremark', label: '更多标记', group: '文字', cssSelector: 'button:has(.ne-icon-t-moremark)' },
  { name: 'fontColor', label: '字体颜色', group: '文字', cssSelector: 'button:has(.ne-embed-icon-t-font-color)' },
  { name: 'bgColor', label: '背景色', group: '文字', cssSelector: 'button:has(.ne-embed-icon-t-bg-color)' },
  { name: 'alignment', label: '对齐', group: '段落', cssSelector: 'button:has(.ne-icon-t-alignment-left)' },
  { name: 'unorderedList', label: '无序列表', group: '段落', cssSelector: 'button:has(.ne-icon-t-unorder-list)' },
  { name: 'orderedList', label: '有序列表', group: '段落', cssSelector: 'button:has(.ne-icon-t-order-list)' },
  { name: 'indent', label: '缩进', group: '段落', cssSelector: 'button:has(.ne-icon-editor-indent)' },
  { name: 'lineHeight', label: '行高', group: '段落', cssSelector: 'button:has(.ne-icon-editor-lineHeight)' },
  { name: 'taskList', label: '任务列表', group: '段落', cssSelector: 'button:has(.ne-icon-t-task-list)' },
  { name: 'link', label: '链接', group: '插入', cssSelector: '.ne-ui-toolbar-link' },
  { name: 'quote', label: '引用', group: '插入', cssSelector: 'button:has(.ne-icon-t-quote)' },
  { name: 'hr', label: '分割线', group: '插入', cssSelector: '.ne-ui-toolbar-hr' },
  { name: 'searchreplace', label: '查找替换', group: '工具', cssSelector: '.ne-ui-toolbar-search' },
]

/** 四档字号方案：正文与标题联动（小/标准/大/特大） */
export const FONT_SCHEMES: Record<string, {body: number, h1: number, h2: number, h3: number}> = {
  small:    {body: 12, h1: 24, h2: 20, h3: 18},
  standard: {body: 15, h1: 28, h2: 24, h3: 20},
  large:    {body: 16, h1: 32, h2: 28, h3: 24},
  xlarge:   {body: 19, h1: 36, h2: 32, h3: 28},
}

/** 编辑器字号方案设置项（知识/日志共用） */
export const fontSizeSchemeItem: SettingItem = {
  key: 'fontSizeScheme',
  label: '字号方案',
  description: '整体字号方案：同时调整正文与标题字号',
  type: 'select' as const,
  defaultValue: 'standard',
  selectOptions: [
    { value: 'small', label: '小（正文12px）' },
    { value: 'standard', label: '标准（正文15px）' },
    { value: 'large', label: '大（正文16px）' },
    { value: 'xlarge', label: '特大（正文19px）' },
  ],
}

/** 编辑器引擎级设置项（知识/日志共用） */
export const editorEngineItems: SettingItem[] = [
  { key: 'darkMode', label: '暗黑模式', description: '编辑器使用深色主题', type: 'boolean', booleanDefault: false },
  fontSizeSchemeItem,
  { key: 'fullscreen', label: '全屏模式', description: '启用编辑器全屏按钮', type: 'boolean', booleanDefault: false },
  { key: 'floatToolbar', label: '选中文字浮动工具栏', description: '选中文字后显示浮动格式工具条（加粗/颜色/高亮等），类似幕布', type: 'boolean', booleanDefault: true },
]

/** 设置页区块定义：后续新增模块（日志/TODO）设置时在此追加 */
export const settingSections: SettingSection[] = [
  {
    module: 'global',
    title: '全局',
    items: [],
  },
  {
    module: 'todo',
    title: 'TODO',
    items: [],
  },
  {
    module: 'diary',
    title: '日志',
    items: [
      {
        key: 'slashHidden',
        label: 'slash 快捷插入组件',
        description: '控制输入 / 弹出的插入面板中显示哪些组件',
        options: slashComponentOptions,
      },
      {
        key: 'toolbarHidden',
        label: '编辑器工具栏按钮',
        description: '控制日志模块编辑器顶部工具栏显示哪些按钮',
        options: toolbarOptions,
      },
      ...editorEngineItems,
    ],
  },
  {
    module: 'knowledge',
    title: '知识模块',
    items: [
      {
        key: 'slashHidden',
        label: 'slash 快捷插入组件',
        description: '控制输入 / 弹出的插入面板中显示哪些组件',
        options: slashComponentOptions,
      },
      {
        key: 'toolbarHidden',
        label: '编辑器工具栏按钮',
        description: '控制知识模块编辑器顶部工具栏显示哪些按钮',
        options: toolbarOptions,
      },
      {
        key: 'typography',
        label: '编辑器排版风格',
        description: '经典优雅（标题间距宽松）或传统紧凑（标题间距紧凑）',
        type: 'select',
        selectOptions: [
          { value: 'classic', label: '经典优雅' },
          { value: 'traditional', label: '传统紧凑' },
        ],
      },
      {
        key: 'paragraphSpacing',
        label: '段落间距',
        description: '正文段落之间的垂直间距',
        type: 'select',
        selectOptions: [
          { value: 'default', label: '默认' },
          { value: 'relax', label: '宽松' },
        ],
      },
      // 引擎级功能配置（字号方案/暗黑模式/全屏/浮动工具栏）
      ...editorEngineItems,
    ],
  },
]
