import sys
from playwright.sync_api import sync_playwright
URL = (sys.argv[1].rstrip('/') if len(sys.argv) > 1 else 'http://localhost:8766') + '/?debug'
JS_LAYOUT = """() => {
  const small = [...document.querySelectorAll('button')].filter(b => b.offsetParent && (b.offsetWidth < 40 || b.offsetHeight < 40))
     .map(b => (b.title || b.textContent).trim().slice(0,18) + ' ' + b.offsetWidth + 'x' + b.offsetHeight);
  const top = document.getElementById('topbar');
  const tb = document.getElementById('toolbar');
  return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, topOverflow: top.scrollWidth > top.clientWidth,
           toolbarScrolls: tb.scrollHeight > tb.clientHeight, small };
}"""
with sync_playwright() as p:
    for name in ['iPad (gen 7) landscape', 'iPad (gen 7)', 'iPhone 13', 'iPhone 13 landscape']:
        dev = p.devices[name]
        b = p.chromium.launch(); ctx = b.new_context(**dev); pg = ctx.new_page()
        errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('physix.tutorial.done', '1')"); pg.goto(URL); pg.wait_for_timeout(500)
        home_wider = pg.evaluate("document.getElementById('home').scrollWidth > innerWidth")
        pg.locator('#project-list .card.new').tap(); pg.wait_for_timeout(300)
        lay = pg.evaluate(JS_LAYOUT)
        # touch: open Shapes, pick Ball and tap the stage
        pg.locator('[data-group="shapes"]').tap(); pg.locator('.flyout:not([hidden]) [data-tool="circle"]').tap()
        box = pg.locator('#canvas').bounding_box()
        pg.touchscreen.tap(box['x'] + box['width']*0.5, box['y'] + box['height']*0.3)
        n = pg.evaluate("window.__physix.state.scene.bodies.filter(b=>b.kind==='circle').length")
        pg.screenshot(path=f"/tmp/suite/dev-{name.replace(' ','_').replace('(','').replace(')','')}.png")
        print(f"{name}: {dev['viewport']} homeWider={home_wider} pageWider={lay['scrollW']>lay['innerW']} topbarOverflow={lay['topOverflow']} toolbarScrolls={lay['toolbarScrolls']} balls={n} small={lay['small'][:6]} errs={errs[:2]}")
        b.close()
