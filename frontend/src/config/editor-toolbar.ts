/**
 * 知识模块编辑器工具栏配置
 *
 * 注意：yuque-editor-core 的 disabledToolbarItems prop 实际行为是
 * "设置工具栏要显示的项目"（白名单），而非"隐藏某些项目"（黑名单）。
 * 传空数组 [] 会导致工具栏完全为空。
 *
 * 如需隐藏特定按钮，需要用 toolBarItems 明确指定要保留的全部按钮列表。
 * 待确认具体按钮 ID 后再启用此配置。
 */
export const disabledToolbarItems: string[] = []
