/**
 * antd-theme.ts — Ant Design Vue 4.x 主题配置
 *
 * 将「知序 Design Language v1」(PRD 原型靛蓝冷色调) 映射到 Ant Design Token 系统，
 * 通过 ConfigProvider 全局注入，确保视觉统一。令牌来源见 AGENTS.md 设计风格规范。
 */

export const themeConfig = {
  cssVar: true,
  token: {
    colorPrimary: '#4F6DF7',
    colorPrimaryHover: '#6E87F9',
    colorPrimaryActive: '#3D5AE6',
    colorBgBase: '#F9FAFB',
    colorBgContainer: '#FFFFFF',
    colorBgElevated: '#FFFFFF',
    colorBgLayout: '#F9FAFB',
    colorBgSpotlight: '#F2F3F6',
    colorTextBase: '#1C1E26',
    colorText: '#1C1E26',
    colorTextSecondary: '#5C6370',
    colorTextTertiary: '#9CA3AF',
    colorTextDisabled: '#9CA3AF',
    colorBorder: '#E5E7EB',
    colorBorderSecondary: '#E5E7EB',
    colorSuccess: '#16A34A',
    colorWarning: '#D97706',
    colorError: '#DC2626',
    colorInfo: '#4F6DF7',
    borderRadius: 8,
    borderRadiusLG: 12,
    borderRadiusSM: 4,
    fontSize: 14,
    fontFamily: "'Inter', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif",
    sizeStep: 4,
    sizeUnit: 4,
    wireframe: false,
  },
  components: {
    Menu: {
      itemBg: 'transparent',
      itemMarginInline: 8,
      itemBorderRadius: 8,
      itemHeight: 40,
      itemColor: '#5C6370',
      itemHoverColor: '#1C1E26',
      itemHoverBg: '#F2F3F6',
      itemSelectedColor: '#4F6DF7',
      itemSelectedBg: 'rgba(79,109,247,0.10)',
      activeBarWidth: 0,
      activeBarHeight: 0,
      itemPaddingInline: 12,
    },
    Tree: {
      nodeSelectedBg: 'rgba(79,109,247,0.10)',
      nodeHoverBg: '#F2F3F6',
      colorText: '#5C6370',
      colorPrimary: '#4F6DF7',
      titleHeight: 32,
    },
  },
}
