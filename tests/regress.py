"""Physix regression suite: drives the real app in Chromium and checks every feature (47 checks).
Usage:  npm run dev   (in another terminal)   then:   python3 tests/regress.py http://localhost:5173 [--quick]
Needs:  pip install playwright && playwright install chromium   (--quick skips the slow "can it be won by doing nothing" waits)"""
from playwright.sync_api import sync_playwright

BASE = sys.argv[1].rstrip('/')
QUICK = '--quick' in sys.argv
URL = BASE + '/?debug'
SCENE = "JSON.parse(JSON.stringify(window.__physix.state.scene))"
results = []

def check(name, ok, info=''):
    results.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{info}]' if info else ''))

def fresh(pg, template=None):
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('physix.tutorial.done', '1')"); pg.goto(URL); pg.wait_for_timeout(300)
    if template: pg.select_option('#sel-template', template); pg.wait_for_timeout(100)

def scene(pg, expr): return pg.evaluate(f"(()=>{{const s={SCENE};return {expr}}})()")
def kinds(pg): return scene(pg, "s.bodies.map(b=>b.kind)")
def tool(pg, key): pg.keyboard.press(key)
def drag(pg, pts, steps=4):
    pg.mouse.move(*pts[0]); pg.mouse.down()
    for p in pts[1:]: pg.mouse.move(*p, steps=steps)
    pg.mouse.up()

with sync_playwright() as p:
    br = p.chromium.launch()
    ctx = br.new_context(viewport={'width': 1280, 'height': 800})
    pg = ctx.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)

    # ---- startup
    fresh(pg)
    check('loads with car example', scene(pg, "s.joints.filter(j=>j.kind==='motor').length") == 2)

    # ---- building tools
    fresh(pg, 'empty')
    tool(pg, '2'); pg.mouse.click(400, 300)
    tool(pg, '3'); drag(pg, [(500, 250), (580, 300)])
    tool(pg, '4'); drag(pg, [(650, 250)] + [(650 + 50*math.cos(a/12*2*math.pi), 280 + 40*math.sin(a/12*2*math.pi)) for a in range(13)], 2)
    tool(pg, '5'); drag(pg, [(300, 450), (500, 520)])
    k = kinds(pg)
    check('ball / box / draw / ramp create shapes', k.count('circle') == 1 and k.count('box') == 1 and k.count('poly') == 1 and k.count('line') == 1, k)
    tool(pg, '6'); pg.mouse.click(400, 300)                         # pin ball to background
    tool(pg, '8'); pg.mouse.click(540, 275); pg.mouse.click(700, 280)  # glue box -> blob (two taps)
    tool(pg, '9'); drag(pg, [(400, 300), (540, 275)])                 # spring ball -> box
    tool(pg, '0'); drag(pg, [(700, 150), (700, 280)])                 # rope background -> blob
    tool(pg, 'r'); pg.mouse.click(540, 275)                          # rocket on box
    tool(pg, 'w'); drag(pg, [(800, 450), (1000, 560)])
    tool(pg, 'g'); pg.mouse.click(1050, 300)
    tool(pg, 's'); pg.mouse.click(900, 300)
    jk = scene(pg, "s.joints.map(j=>j.kind).sort().join(',')")
    check('pin / glue / spring / rope joints', jk == 'glue,hinge,rope,spring', jk)
    check('rocket / water / goal / star', scene(pg, "s.thrusters.length") == 1 and all(x in kinds(pg) for x in ['water', 'goal', 'star']))

    # ---- undo / redo
    n = len(kinds(pg)); pg.keyboard.press('Control+z'); n2 = len(kinds(pg)); pg.keyboard.press('Control+Shift+z')
    check('undo / redo', n2 == n - 1 and len(kinds(pg)) == n)

    # ---- play / stop restores the setup
    before = scene(pg, "JSON.stringify(s.bodies.map(b=>[b.x,b.y]))")
    pg.keyboard.press(' '); pg.wait_for_timeout(1200)
    moved = pg.evaluate("(()=>{const {physics}=window.__physix;return physics.order.some(b=>b.isDynamic()&&Math.abs(b.getLinearVelocity().y)+Math.abs(b.getLinearVelocity().x)>0.01||b.getPosition().y<0)})()")
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    after = scene(pg, "JSON.stringify(s.bodies.map(b=>[b.x,b.y]))")
    check('play runs the simulation', moved)
    check('stop restores the exact setup', before == after)

    # ---- selection, inspector, resize, erase
    fresh(pg, 'empty')
    tool(pg, '2'); pg.mouse.click(640, 300)
    tool(pg, '1'); pg.mouse.click(640, 300); pg.wait_for_timeout(50)
    check('inspector opens on tap', pg.is_visible('#inspector'))
    pg.click('[data-act="fixed"]'); check('stuck toggle', scene(pg, "s.bodies.find(b=>b.kind==='circle').fixed") is True)
    drag(pg, [(654, 314), (700, 360)])
    r = scene(pg, "s.bodies.find(b=>b.kind==='circle').r"); check('resize handle', r > 1.5, round(r, 2))
    tool(pg, '3'); pg.mouse.click(900, 300); tool(pg, '8'); pg.mouse.click(640, 300); pg.mouse.click(900, 300)
    tool(pg, 'e'); pg.mouse.click(770, 300)  # middle of the glue stick
    check('eraser removes a joint but not the shapes', scene(pg, "s.joints.length") == 0 and len(kinds(pg)) == 3)
    pg.mouse.click(900, 300); check('eraser removes a shape', len(kinds(pg)) == 2)

    # ---- motor flip + breakable rope snaps
    fresh(pg, 'car')
    tool(pg, '1'); pg.mouse.click(710, 580); pg.click('[data-act="flip"]')
    check('motor flip from inspector', 8 in scene(pg, "s.joints.map(j=>j.speed)"))
    fresh(pg, 'empty')
    pg.click('[data-material="heavy"]'); tool(pg, '3'); drag(pg, [(600, 350), (680, 390)])
    tool(pg, '0'); drag(pg, [(640, 200), (640, 370)])
    tool(pg, '1'); pg.mouse.click(640, 280); pg.click('[data-act="break"]')
    pg.keyboard.press(' '); hints = []
    for _ in range(15): pg.wait_for_timeout(100); hints.append(pg.inner_text('#hint'))
    check('breakable rope snaps', any('Snap' in h for h in hints)); pg.keyboard.press('Escape')

    # ---- water: light floats, heavy sinks
    fresh(pg, 'pool'); pg.keyboard.press(' '); pg.wait_for_timeout(5000)
    ys = pg.evaluate("(()=>{const o={};for(const b of window.__physix.physics.order){const s=b.getUserData();if(s.kind==='box'&&!s.fixed)o[s.material]=b.getPosition().y}return o})()")
    check('water: light floats above heavy', ys['light'] > 2.0 and ys['heavy'] < 1.2, {k: round(v, 2) for k, v in ys.items()})
    pg.keyboard.press('Escape')

    # ---- challenges: can't win by doing nothing, can win with the intended trick
    SOL = {
        'ramp': "s.bodies.push({id:'sol',kind:'line',x:-7,y:5,angle:0,points:[{x:0,y:0},{x:12.2,y:-1.5}],fixed:true,material:'normal',color:'#8d6e63'})",
        'bridge': "s.bodies.push({id:'sol',kind:'line',x:-4.5,y:4,angle:0,points:[{x:0,y:0},{x:9,y:0}],fixed:true,material:'normal',color:'#8d6e63'})",
        'sky': "const h=s.bodies.find(b=>b.hero); s.thrusters.push({id:'r1',body:h.id,local:{x:0,y:-0.4},dir:{x:0,y:1},power:1})",
        'pond': "const h=s.bodies.find(b=>b.hero); s.thrusters.push({id:'r1',body:h.id,local:{x:0,y:0},dir:{x:1,y:0},power:1})",
        'seesaw': "s.bodies.push({id:'sol',kind:'box',x:3.4,y:8,angle:0,w:1.2,h:1.2,fixed:false,material:'heavy',color:'#777'})",
        'buttoncar': "s.bodies.push({id:'sol',kind:'circle',x:-1,y:3,angle:0,r:0.4,fixed:false,material:'normal',color:'#777'})",
        'space': "const h=s.bodies.find(b=>b.hero); s.thrusters.push({id:'r1',body:h.id,local:{x:0,y:0},dir:{x:1,y:0},power:1})",
        'topple': "s.bodies.push({id:'ramp',kind:'line',x:-9,y:7,angle:0,points:[{x:0,y:0},{x:7,y:-4.5}],fixed:true,material:'normal',color:'#8d6e63'}); s.bodies.push({id:'sol',kind:'circle',x:-8.5,y:7.8,angle:0,r:0.6,fixed:false,material:'heavy',color:'#777'})",
    }
    for i, lid in enumerate(['ramp', 'bridge', 'sky', 'pond', 'seesaw', 'buttoncar', 'space', 'topple']):
        fresh(pg); pg.click('#btn-levels'); pg.locator('.level-card').nth(i).click(); pg.wait_for_timeout(150)
        if not QUICK:
            pg.keyboard.press(' '); pg.wait_for_timeout(6000); unsolved = pg.is_visible('#win'); pg.keyboard.press('Escape')
        else:
            unsolved = False
        pg.evaluate(f"(()=>{{const s={SCENE};{SOL[lid]};localStorage.setItem('physix.scene.v1',JSON.stringify(s))}})()")
        pg.goto(URL); pg.wait_for_timeout(300); pg.keyboard.press(' ')
        won = False
        for _ in range(24):
            pg.wait_for_timeout(500)
            if pg.is_visible('#win'): won = True; break
        check(f'challenge "{lid}": not won by doing nothing, won with solution', not unsolved and won)

    # ---- gallery + share
    fresh(pg, 'car')
    pg.click('#btn-gallery'); pg.fill('#world-name', 'Test world'); pg.click('#world-save'); pg.wait_for_timeout(100)
    check('gallery saves a world with picture', pg.locator('.world-card img').count() == 1)
    pg.click('#gallery-close'); pg.select_option('#sel-template', 'pool')
    pg.click('#btn-gallery'); pg.locator('.world-card img').first.click(); pg.wait_for_timeout(100)
    check('gallery opens the saved world', scene(pg, "s.joints.filter(j=>j.kind==='motor').length") == 2)
    pg.click('#btn-share'); pg.wait_for_timeout(300)
    link = pg.input_value('#share-link'); pg.click('#share-close')
    check('share makes a QR code', pg.evaluate("!document.getElementById('qr').hidden"))
    friend = br.new_context(viewport={'width': 1280, 'height': 800}).new_page()
    friend.goto(link.replace(BASE + '/', BASE + '/?debug')); friend.wait_for_timeout(600)
    check('friend opens the shared world', friend.evaluate(f"(()=>{{const s={SCENE};return s.joints.filter(j=>j.kind==='motor').length}})()") == 2)
    friend.goto(BASE + '/#w=broken'); friend.wait_for_timeout(400)
    check('broken link is handled', 'broken' in friend.inner_text('#hint'))

    # ---- pinch zoom (touch)
    fresh(pg, 'empty')
    cdp = ctx.new_cdp_session(pg); z0 = pg.evaluate("window.__physix.cam.zoom")
    def touch(t, pts): cdp.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})
    touch('touchStart', [(600, 350), (680, 350)])
    for d in range(1, 8): touch('touchMove', [(600 - d * 10, 350), (680 + d * 10, 350)])
    touch('touchEnd', []); z1 = pg.evaluate("window.__physix.cam.zoom")
    check('two-finger pinch zooms', z1 > z0 * 2, f'{z0:.2f} -> {z1:.2f}')

    # ---- smooth follow camera (followed car should not judder on screen)
    fresh(pg, 'car'); pg.keyboard.press(' ')
    data = pg.evaluate("""async () => {
      const { physics, cam, state } = window.__physix; const out = [];
      const orig = physics.withSmoothPoses.bind(physics);
      physics.withSmoothPoses = (a, fn) => orig(a, () => { fn(); const b = physics.bodies.get(state.scene.followId);
        if (b) out.push((b.getPosition().x - cam.x) * cam.scale); });
      await new Promise(r => setTimeout(r, 2000)); physics.withSmoothPoses = orig; return out; }""")
    d = [data[i + 1] - data[i] for i in range(len(data) - 1)][len(data) // 4: 3 * len(data) // 4]
    jit = statistics.mean(abs(d[i + 1] - d[i]) for i in range(len(d) - 1))
    check('follow camera is smooth', jit < 0.1, f'{jit:.3f}px')
    pg.keyboard.press('Escape')

    # ---- limits: a full world refuses new shapes politely
    fresh(pg, 'empty')
    pg.evaluate("""(()=>{const s=window.__physix.state.scene; for(let i=0;i<300;i++) s.bodies.push({id:'f'+i,kind:'circle',x:-10+(i%30)*0.7,y:1+Math.floor(i/30)*0.7,angle:0,r:0.3,fixed:true,material:'normal',color:'#888'});
      localStorage.setItem('physix.scene.v1', JSON.stringify(s));})()""")
    pg.goto(URL); pg.wait_for_timeout(300)
    tool(pg, '2'); pg.mouse.click(640, 150); hint = pg.inner_text('#hint')
    check('limit: full world says so instead of adding', len(kinds(pg)) == 301 and 'lot of things' in hint, hint)
    # ---- things that fall off the world are removed while playing
    fresh(pg, 'empty')
    pg.evaluate("""(()=>{const s=window.__physix.state.scene; s.bodies.push({id:'lost',kind:'circle',x:260,y:3,angle:0,r:0.5,fixed:false,material:'normal',color:'#f00'}); localStorage.setItem('physix.scene.v1', JSON.stringify(s));})()""")
    pg.goto(URL); pg.wait_for_timeout(300); pg.keyboard.press(' '); pg.wait_for_timeout(4500)
    gone = pg.evaluate("!window.__physix.physics.bodies.has('lost')"); pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    back = pg.evaluate("window.__physix.physics.bodies.has('lost')")
    check('fallen objects are removed while playing, back after Stop', gone and back)

    # ---- press every button once (smoke test for wiring)
    fresh(pg, 'car')
    for sel in ['#btn-slow', '#btn-gravity', '#btn-trails', '#btn-sound', '#btn-sound', '#btn-zoom-in', '#btn-zoom-out', '#btn-zoom-home',
                '#btn-undo', '#btn-redo', '#btn-gravity', '#btn-trails', '#btn-slow']:
        if pg.is_enabled(sel): pg.click(sel)
    pg.click('#btn-play'); pg.wait_for_timeout(300); pg.click('#btn-play'); pg.click('#btn-play'); pg.click('#btn-stop')
    pg.click('#btn-levels'); pg.click('#levels-close')
    pg.click('#btn-gallery'); pg.click('#gallery-close')
    pg.click('#btn-share'); pg.wait_for_timeout(200); pg.click('#share-copy'); pg.click('#share-close')
    with pg.expect_download() as dl: pg.click('#btn-gallery'); pg.click('#btn-export')
    path = dl.value.path(); pg.click('#gallery-close')
    pg.select_option('#sel-template', 'pool'); pg.click('#btn-gallery'); pg.set_input_files('#file-input', path); pg.wait_for_timeout(200)
    check('download + open file round trip', scene(pg, "s.joints.filter(j=>j.kind==='motor').length") == 2)
    for t in ['dominoes', 'cradle', 'pool', 'empty', 'car']: pg.select_option('#sel-template', t)
    tool(pg, '1'); pg.mouse.click(710, 560)
    for act in ['fixed', 'fixed', 'follow', 'hero', 'hero', 'rotl', 'rotr', 'color']:
        if pg.is_visible(f'[data-act="{act}"]'): pg.click(f'[data-act="{act}"]')
    for k in ['1','2','3','4','5','6','7','8','9','0','r','w','g','s','e','Escape']: pg.keyboard.press(k)
    pg.click('#btn-levels'); pg.locator('.level-card').nth(2).click()
    pg.evaluate("(()=>{const {state}=window.__physix; const h=state.scene.bodies.find(b=>b.hero); state.scene.thrusters.push({id:'r9',body:h.id,local:{x:0,y:-0.4},dir:{x:0,y:1},power:1})})()")
    pg.click('#btn-play'); pg.wait_for_selector('#win:not([hidden])', timeout=8000)
    pg.click('#win-keep'); pg.wait_for_timeout(200); pg.click('#btn-stop')
    pg.click('#btn-play'); pg.wait_for_selector('#win:not([hidden])', timeout=8000); pg.click('#win-next'); pg.wait_for_timeout(200)
    check('every button works without errors; win → next goes to the next level', scene(pg, "s.level") == 'pond' and not errors, errors[:2])

    # ---- "when → then": button + wires made with the real tools
    fresh(pg, 'car')
    tool(pg, 'b'); pg.mouse.click(400, 620)
    tool(pg, '2'); pg.mouse.click(400, 200)
    tool(pg, 'x'); pg.mouse.click(400, 615); pg.mouse.click(622, 580); pg.mouse.click(400, 615); pg.mouse.click(710, 580)
    check('wire tool connects a button to two motors', scene(pg, "s.wires.length") == 2)
    carx = "(()=>{const {physics,state}=window.__physix; const c=state.scene.bodies.find(b=>b.kind==='box'); return physics.bodies.get(c.id).getPosition().x})()"
    pg.keyboard.press(' '); pg.wait_for_timeout(700); x_wait = pg.evaluate(carx)
    pg.wait_for_timeout(1800); x_go = pg.evaluate(carx); pg.keyboard.press('Escape'); pg.wait_for_timeout(2000)  # camera glides home
    check('car waits for the button, then drives', abs(x_wait) < 0.05 and x_go > 0.5, f'{x_wait:.2f} -> {x_go:.2f}')
    tool(pg, '1'); pg.mouse.click(400, 615)
    pg.click('[data-act="do-stop"]'); check('button action can be changed', scene(pg, "s.bodies.find(b=>b.kind==='button').action") == 'stop')
    tool(pg, 'e'); pg.mouse.click(622, 580)
    check('erasing a motor also removes its wire', scene(pg, "s.wires.length") == 1)

    # ---- blocked tools in a challenge
    fresh(pg); pg.click('#btn-levels'); pg.locator('.level-card').nth(4).click(); pg.wait_for_timeout(150)
    tool(pg, 'r')
    check('blocked tool cannot be picked in a challenge', pg.evaluate("window.__physix.state.tool") != 'rocket' and 'Not in this challenge' in pg.inner_text('#hint'))
    check('blocked tool is shown crossed out', 'blocked' in pg.get_attribute('[data-tool="rocket"]', 'class'))

    # ---- challenge with wires survives a share link
    fresh(pg); pg.click('#btn-levels'); pg.locator('.level-card').nth(5).click(); pg.wait_for_timeout(150)
    pg.click('#btn-share'); pg.wait_for_timeout(300); link = pg.input_value('#share-link'); pg.click('#share-close')
    f2 = br.new_context(viewport={'width': 1280, 'height': 800}).new_page()
    f2.goto(link.replace(BASE + '/', BASE + '/?debug')); f2.wait_for_timeout(600)
    check('shared challenge keeps its wires, locks and blocked tools',
          f2.evaluate("(()=>{const s=window.__physix.state.scene; return s.wires.length===2 && s.wires.every(w=>w.locked) && s.blockedTools.includes('rocket') && s.level==='buttoncar'})()"))

    # ---- tutorial
    pg.goto(URL); pg.evaluate("localStorage.clear()"); pg.goto(URL); pg.wait_for_timeout(400)
    steps = [pg.inner_text('#coach-text')]
    pg.click('[data-tool="circle"]'); pg.wait_for_timeout(300); steps.append(pg.inner_text('#coach-text'))
    pg.mouse.click(640, 250); pg.wait_for_timeout(300); steps.append(pg.inner_text('#coach-text'))
    pg.click('#btn-play'); pg.wait_for_timeout(600); steps.append(pg.inner_text('#coach-text'))
    pg.click('#btn-stop'); pg.wait_for_timeout(300); steps.append(pg.inner_text('#coach-text'))
    pg.click('[data-tool="pen"]'); drag(pg, [(560, 350), (760, 520)], 6); pg.wait_for_timeout(300); steps.append(pg.inner_text('#coach-text'))
    pg.click('#btn-play'); pg.wait_for_timeout(400); steps.append(pg.inner_text('#coach-text'))
    pg.click('#coach-done'); pg.goto(URL); pg.wait_for_timeout(300)
    check('tutorial: first visit, 7 steps in order, not shown again', len(set(steps)) == 7 and 'builder' in steps[-1] and not pg.is_visible('#coach'), steps[-1][:30])
    pg.click('#btn-help'); pg.wait_for_timeout(200)
    check('❓ starts the tutorial again', pg.is_visible('#coach')); pg.click('#coach-skip')

    # ---- graph + forces
    fresh(pg, 'pool')
    tool(pg, '2'); pg.mouse.click(420, 180); tool(pg, '1'); pg.mouse.click(420, 180); pg.click('[data-act="graph"]'); pg.click('#btn-forces')
    pg.keyboard.press(' '); pg.wait_for_timeout(2500)
    pts = pg.evaluate("window.__physix.state.graphData.length")
    check('graph records speed and height while playing', pts > 20 and 'speed' in pg.inner_text('#graph-values'), pts)
    check('forces legend shows while playing', pg.is_visible('#forces-legend'))
    has_water = pg.evaluate("[...window.__physix.physics.forceLog.values()].some(f=>Math.abs(f.water.y)>0)")
    check('water forces are measured for the arrows', has_water)
    pg.keyboard.press('Escape')

    check('no errors in the console', not errors, errors[:3])
    br.close()

failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} passed' + (f' — FAILED: {failed}' if failed else ''))
sys.exit(1 if failed else 0)
