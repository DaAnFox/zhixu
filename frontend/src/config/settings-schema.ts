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
  options: SwitchOption[]
}

export interface SettingSection {
  /** 模块标识：knowledge / diary / todo ... */
  module: string
  title: string
  items: SettingItem[]
}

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
    items: [],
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
    ],
  },
]
