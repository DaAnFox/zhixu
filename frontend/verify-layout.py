"""验证新布局：右侧独立大纲面板 + 编辑器居中 max-width"""
from playwright.sync_api import sync_playwright

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        
        # 访问页面
        page.goto('http://127.0.0.1:5174/#/knowledge')
        page.wait_for_load_state('networkidle')
        page.wait_for_timeout(1000)
        
        # 截图
        page.screenshot(path='/tmp/layout-1.png', full_page=False)
        
        # 点击第一个分类
        folders = page.query_selector_all('.tree-item.cat-item')
        if folders:
            folders[0].click()
            page.wait_for_timeout(300)
        
        # 点击第一个文档
        docs = page.query_selector_all('.tree-item.doc-item')
        if docs:
            docs[0].click()
            page.wait_for_timeout(3000)  # 等待编辑器加载
        
        # 截图查看布局
        page.screenshot(path='/tmp/layout-2.png', full_page=False)
        
        # 验证关键布局元素
        result = page.evaluate('''() => {
            const r = {};
            
            // 检查 outline-panel
            const outline = document.querySelector('.outline-panel');
            r.hasOutline = !!outline;
            if (outline) {
                const rect = outline.getBoundingClientRect();
                r.outline = {
                    x: Math.round(rect.x),
                    y: Math.round(rect.y),
                    width: Math.round(rect.width),
                    height: Math.round(rect.height)
                };
                r.outlineDisplay = getComputedStyle(outline).display;
            }
            
            // 检查 ne-editor-body
            const body = document.querySelector('.ne-editor-body');
            r.hasBody = !!body;
            if (body) {
                const rect = body.getBoundingClientRect();
                r.body = {
                    x: Math.round(rect.x),
                    y: Math.round(rect.y),
                    width: Math.round(rect.width),
                    height: Math.round(rect.height)
                };
            }
            
            // 检查 engine
            const engine = document.querySelector('.ne-engine');
            r.hasEngine = !!engine;
            if (engine) {
                r.engineWidth = engine.offsetWidth;
                r.engineMaxWidth = getComputedStyle(engine).maxWidth;
            }
            
            // 检查工具栏
            const toolbar = document.querySelector('.ne-ui');
            r.hasToolbar = !!toolbar;
            if (toolbar) {
                const rect = toolbar.getBoundingClientRect();
                r.toolbar = {
                    height: Math.round(rect.height),
                    top: Math.round(rect.top)
                };
            }
            
            // 检查页面是否有横向滚动
            r.pageScrollWidth = document.documentElement.scrollWidth;
            r.pageClientWidth = document.documentElement.clientWidth;
            r.hasHorizontalScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth;
            
            return r;
        }''')
        
        print("=== 布局验证结果 ===")
        print(f"Outline Panel: {result.get('hasOutline')}")
        if result.get('outline'):
            print(f"  位置: x={result['outline']['x']}, y={result['outline']['y']}")
            print(f"  尺寸: {result['outline']['width']}x{result['outline']['height']}")
        print(f"Editor Body: {result.get('hasBody')}")
        if result.get('body'):
            print(f"  位置: x={result['body']['x']}, y={result['body']['y']}")
            print(f"  尺寸: {result['body']['width']}x{result['body']['height']}")
        print(f"Engine: width={result.get('engineWidth')}, maxWidth={result.get('engineMaxWidth')}")
        print(f"Toolbar: {result.get('hasToolbar')}")
        if result.get('toolbar'):
            print(f"  高度: {result['toolbar']['height']}, top: {result['toolbar']['top']}")
        print(f"页面横向滚动: {result.get('hasHorizontalScroll')}")
        
        # 验证 outline-panel 是否在 toolbar 下方
        if result.get('outline') and result.get('toolbar'):
            outline_y = result['outline']['y']
            toolbar_h = result['toolbar']['height']
            toolbar_top = result['toolbar']['top']
            expected_outline_y = toolbar_top + toolbar_h
            
            if abs(outline_y - expected_outline_y) < 10:
                print("✅ Outline Panel 正确位于 Toolbar 下方")
            else:
                print(f"❌ Outline Panel 位置不正确: y={outline_y}, 预期 y≈{expected_outline_y}")
        
        # 验证 engine 宽度不超过 max-width
        if result.get('engineWidth') and result.get('engineMaxWidth'):
            max_w = int(result['engineMaxWidth'].replace('px', ''))
            if result['engineWidth'] <= max_w:
                print(f"✅ Engine 宽度 ({result['engineWidth']}) 不超过 max-width ({max_w})")
            else:
                print(f"❌ Engine 宽度 ({result['engineWidth']}) 超过 max-width ({max_w})")
        
        # 验证无页面横向滚动
        if not result.get('hasHorizontalScroll'):
            print("✅ 无页面横向滚动")
        else:
            print("❌ 存在页面横向滚动！")
        
        browser.close()

if __name__ == '__main__':
    main()
