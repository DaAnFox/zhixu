/**
 * antd-theme.ts — Ant Design Vue 4.x 主题配置
 *
 * 将知序设计令牌映射到 Ant Design Token 系统，
 * 通过 ConfigProvider 全局注入，确保视觉统一。
 */

export const themeConfig = {
  token: {
    colorPrimary: '#E8832A',
    colorPrimaryHover: '#FF9A3C',
    colorPrimaryActive: '#CC6B1A',
    colorBgBase: '#FAF9F7',
    colorBgContainer: '#FFFFFF',
    colorBgElevated: '#FFFFFF',
    colorBgLayout: '#FAF9F7',
    colorBgSpotlight: '#F3F1EE',
    colorTextBase: '#3D3833',
    colorText: '#3D3833',
    colorTextSecondary: '#7D756B',
    colorTextTertiary: '#9C948A',
    colorBorder: '#E7E4DF',
    colorBorderSecondary: '#E7E4DF',
    colorSuccess: '#4A9D6E',
    colorWarning: '#D4943A',
    colorError: '#C9534A',
    colorInfo: '#5B8DB8',
    borderRadius: 8,
    borderRadiusLG: 12,
    borderRadiusSM: 4,
    fontSize: 14,
    fontFamily: "'Noto Sans SC', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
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
      itemColor: '#7D756B',
      itemHoverColor: '#3D3833',
      itemHoverBg: '#F3F1EE',
      itemSelectedColor: '#E8832A',
      itemSelectedBg: '#FFF8F1',
      activeBarWidth: 0,
      activeBarHeight: 0,
      itemPaddingInline: 12,
    },
  },
}
