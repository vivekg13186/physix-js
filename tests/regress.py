"""Physix regression suite. Usage: python3 regress.py <base-url> [--quick]
Drives the real app in Chromium and checks every feature. Prints PASS/FAIL per check."""
import sys, math, statistics
from playwright.sync_api import sync_playwright

BASE = sys.argv[1].rstrip('/')
QUICK = '--quick' in sys.argv
URL = BASE + '/?debug'
SCENE = "JSON.parse(JSON.stringify(window.__physix.state.scene))"
results = []

def check(name, ok, info=''):
    results.append((name, bool(ok)))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{info}]' if info else ''))

# The old layout had the canvas centre at (667, 432); the new one (side panel closed) at (678, 428).
# Tests that click fixed pixels nudge the camera by that much so every world point keeps its old pixel.
def align_cam(pg): pg.evaluate("(() => { const c = window.__physix.cam; c.x += 11 / 40; c.y -= 4 / 40; })()")

def fresh(pg, template=None):
    """Start clean on the start page, then open a new project or an example in the editor (side panel closed)."""
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('physix.tutorial.done', '1'); localStorage.setItem('physix.panel', 'none')")
    pg.goto(URL); pg.wait_for_timeout(300)
    if template and template != 'empty': pg.click(f'[data-example="{template}"]')
    else: pg.click('#project-list .card.new')
    pg.wait_for_timeout(150); align_cam(pg)

def example(pg, t):
    pg.click('#btn-home'); pg.wait_for_timeout(80)
    if t == 'empty': pg.click('#project-list .card.new')
    else: pg.click(f'[data-example="{t}"]')
    pg.wait_for_timeout(100); align_cam(pg)

def level(pg, i):
    pg.click('#btn-home'); pg.wait_for_timeout(80); pg.locator('#challenge-list .card').nth(i).click(); pg.wait_for_timeout(150); align_cam(pg)

def view(pg, bid):
    pg.click('#btn-view'); pg.click(f'#{bid}'); pg.keyboard.press('Escape')

def material(pg, m):
    pg.click('[data-group="materials"]'); pg.click(f'.flyout:not([hidden]) [data-mat="{m}"]'); pg.wait_for_timeout(50)

def use(pg, group, t):
    pg.click(f'[data-group="{group}"]'); pg.click(f'.flyout:not([hidden]) [data-tool="{t}"]'); pg.wait_for_timeout(30)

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

    # ---- start page
    pg.goto(URL); pg.evaluate("localStorage.clear(); localStorage.setItem('physix.panel', 'none')"); pg.goto(URL); pg.wait_for_timeout(600)
    check('opens on the start page: projects, challenges, examples, guides, tour offer',
          pg.is_visible('#home') and not pg.is_visible('#topbar') and pg.locator('#project-list .card.new').count() == 1
          and pg.locator('#challenge-list .card').count() == 10 and pg.locator('#example-list .card').count() == 9
          and pg.locator('#learn-list .card').count() == 7 and pg.is_visible('#welcome'))
    pg.wait_for_timeout(400)
    check('start page cards have pictures', pg.evaluate("[...document.querySelectorAll('#home canvas.thumb')].filter(c => c.width > 0).length") >= 13)
    pg.click('[data-example="car"]'); pg.wait_for_timeout(200)
    check('an example opens in the editor', pg.is_visible('#topbar') and scene(pg, "s.joints.filter(j=>j.kind==='motor').length") == 2
          and pg.input_value('#project-name') == 'Car 1')
    check('an example is not saved as a project until it is changed', pg.evaluate("JSON.parse(localStorage.getItem('physix.projects.v1')).length") == 0)
    tool(pg, '2'); pg.mouse.click(400, 200); pg.wait_for_timeout(100)
    check('changing it makes it a project', pg.evaluate("JSON.parse(localStorage.getItem('physix.projects.v1')).map(p => p.name).join()") == 'Car 1')
    pg.go_back(); pg.wait_for_timeout(300)
    check("the browser's Back button goes to the start page", pg.is_visible('#home') and pg.locator('#project-list .card[data-project]').count() == 1)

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
    tool(pg, 't'); pg.mouse.click(900, 300)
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
    material(pg, 'heavy'); tool(pg, '3'); drag(pg, [(600, 350), (680, 390)])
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
    for lid in ['ramp', 'bridge', 'sky', 'pond', 'seesaw', 'buttoncar', 'space', 'topple']:  # "drive" is tested with the keys
        fresh(pg); level(pg, pg.evaluate(f"window.__physix.LEVELS.findIndex(l => l.id === '{lid}')"))
        if not QUICK:
            pg.keyboard.press(' '); pg.wait_for_timeout(6000); unsolved = pg.is_visible('#win'); pg.keyboard.press('Escape')
        else:
            unsolved = False
        pg.evaluate(f"(()=>{{const s={SCENE};{SOL[lid]};window.__physix.openScene(s, {{ name: 'solution' }})}})()")
        pg.wait_for_timeout(100); pg.keyboard.press(' ')
        won = False
        for _ in range(24):
            pg.wait_for_timeout(500)
            if pg.is_visible('#win'): won = True; break
        check(f'challenge "{lid}": not won by doing nothing, won with solution', not unsolved and won)

    # ---- my projects + share
    fresh(pg, 'car')
    tool(pg, '2'); pg.mouse.click(400, 200); pg.wait_for_timeout(100)
    pg.click('#project-name'); pg.fill('#project-name', 'Test world'); pg.keyboard.press('Enter'); pg.wait_for_timeout(100)
    pg.click('#btn-home'); pg.wait_for_timeout(500)
    card = pg.locator('#project-list .card[data-project]').first
    check('a project appears on the start page with its name and a picture', card.locator('.title').inner_text() == 'Test world'
          and card.evaluate("c => c.querySelector('canvas').width > 0"))
    card.locator('.more').click(); pg.click('#card-menu [data-cmd="duplicate"]'); pg.wait_for_timeout(200)
    check('a project can be duplicated', pg.locator('#project-list .card[data-project]').count() == 2
          and 'Test world copy' in pg.inner_text('#project-list'))
    pg.locator('#project-list .card[data-project]', has_text='copy').locator('.more').click(); pg.click('#card-menu [data-cmd="rename"]')
    pg.keyboard.press('Control+a'); pg.keyboard.type('Pool copy'); pg.keyboard.press('Enter'); pg.wait_for_timeout(150)
    check('a project can be renamed on its card', 'Pool copy' in pg.inner_text('#project-list'))
    pg.once('dialog', lambda d: d.accept())
    pg.locator('#project-list .card[data-project]', has_text='Pool copy').locator('.more').click(); pg.click('#card-menu [data-cmd="delete"]'); pg.wait_for_timeout(150)
    check('a project can be deleted', pg.locator('#project-list .card[data-project]').count() == 1)
    pg.locator('#project-list .card[data-project]').first.click(); pg.wait_for_timeout(200)
    check('opening a project brings back what was built', scene(pg, "s.bodies.filter(b=>b.kind==='circle').length") == 3
          and pg.input_value('#project-name') == 'Test world')
    pg.click('#btn-share'); pg.wait_for_timeout(300)
    link = pg.input_value('#share-link'); pg.click('#share-close')
    check('share makes a QR code', pg.evaluate("!document.getElementById('qr').hidden"))
    friend = br.new_context(viewport={'width': 1280, 'height': 800}).new_page()
    friend.goto(link.replace(BASE + '/', BASE + '/?debug')); friend.wait_for_timeout(600)
    check('friend opens the shared world in the editor', friend.is_visible('#topbar') and friend.evaluate(f"(()=>{{const s={SCENE};return s.joints.filter(j=>j.kind==='motor').length}})()") == 2)
    friend.goto(BASE + '/#w=broken'); friend.wait_for_timeout(400)
    check('broken link is handled', friend.is_visible('#home') and 'broken' in friend.inner_text('#toast'))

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
      window.__physix.openScene(JSON.parse(JSON.stringify(s)), { name: 'full' });})()""")
    align_cam(pg)
    tool(pg, '2'); pg.mouse.click(640, 150); hint = pg.inner_text('#hint')
    check('limit: full world says so instead of adding', len(kinds(pg)) == 301 and 'lot of things' in hint, hint)
    # ---- things that fall off the world are removed while playing
    fresh(pg, 'empty')
    pg.evaluate("""(()=>{const s=window.__physix.state.scene; s.bodies.push({id:'lost',kind:'circle',x:260,y:3,angle:0,r:0.5,fixed:false,material:'normal',color:'#f00'}); window.__physix.openScene(JSON.parse(JSON.stringify(s)), { name: 'lost' });})()""")
    pg.keyboard.press(' '); pg.wait_for_timeout(4500)
    gone = pg.evaluate("!window.__physix.physics.bodies.has('lost')"); pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    back = pg.evaluate("window.__physix.physics.bodies.has('lost')")
    check('fallen objects are removed while playing, back after Stop', gone and back)

    # ---- press every button once (smoke test for wiring)
    fresh(pg, 'car')
    for bid in ['btn-slow', 'btn-gravity', 'btn-trails', 'btn-forces', 'btn-sound', 'btn-sound', 'btn-stuff', 'btn-tree', 'btn-tree',
                'btn-gravity', 'btn-trails', 'btn-slow', 'btn-forces']:
        view(pg, bid)
    for sel in ['#btn-zoom-in', '#btn-zoom-out', '#btn-zoom-home', '#btn-undo', '#btn-redo', '#btn-panel', '#btn-panel']:
        if pg.is_enabled(sel): pg.click(sel)
    pg.click('#btn-play'); pg.wait_for_timeout(300); pg.click('#btn-play'); pg.click('#btn-play'); pg.click('#btn-stop')
    pg.click('#btn-share'); pg.wait_for_timeout(200); pg.click('#share-copy'); pg.click('#share-close')
    tool(pg, '2'); pg.mouse.click(400, 200)
    pg.click('#btn-home'); pg.wait_for_timeout(200)
    with pg.expect_download() as dl:
        pg.locator('#project-list .card[data-project] .more').first.click(); pg.click('#card-menu [data-cmd="download"]')
    path = dl.value.path()
    pg.set_input_files('#file-input', path); pg.wait_for_timeout(300)
    check('download + open file round trip (opens as a new project)', pg.is_visible('#topbar') and scene(pg, "s.joints.filter(j=>j.kind==='motor').length") == 2
          and pg.evaluate("JSON.parse(localStorage.getItem('physix.projects.v1')).length") == 2)
    for t in ['dominoes', 'cradle', 'pool', 'lab', 'empty', 'car']: example(pg, t)
    tool(pg, '1'); pg.mouse.click(710, 560)
    for act in ['fixed', 'fixed', 'follow', 'hero', 'hero', 'rotl', 'rotr', 'color']:
        if pg.is_visible(f'[data-act="{act}"]'): pg.click(f'[data-act="{act}"]')
    for k in ['1','2','3','4','5','6','7','8','9','0','m','s','d','b','r','w','g','t','n','e','l','k','Escape']: pg.keyboard.press(k)
    for g in ['shapes', 'structures', 'mechanical', 'vehicles', 'forces', 'materials', 'game']:
        pg.click(f'[data-group="{g}"]'); pg.wait_for_timeout(50)
    pg.locator('.flyout:not([hidden]) [data-tool]').first.click()
    level(pg, 2)
    pg.evaluate("(()=>{const {state}=window.__physix; const h=state.scene.bodies.find(b=>b.hero); state.scene.thrusters.push({id:'r9',body:h.id,local:{x:0,y:-0.4},dir:{x:0,y:1},power:1})})()")
    pg.click('#btn-play'); pg.wait_for_selector('#win:not([hidden])', timeout=8000)
    pg.click('#win-keep'); pg.wait_for_timeout(200); pg.click('#btn-stop')
    pg.click('#btn-play'); pg.wait_for_selector('#win:not([hidden])', timeout=8000); pg.click('#win-next'); pg.wait_for_timeout(200)
    check('every button works without errors; win → next goes to the next level', scene(pg, "s.level") == 'pond' and not errors, errors[:2])

    # ---- "when → then": button + wires made with the real tools
    fresh(pg, 'car')
    tool(pg, 'n'); pg.mouse.click(400, 620)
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
    fresh(pg); level(pg, 4)
    tool(pg, 'r')
    check('blocked tool cannot be picked in a challenge', pg.evaluate("window.__physix.state.tool") != 'rocket' and 'Not in this challenge' in pg.inner_text('#hint'))
    check('blocked tool is shown crossed out', 'blocked' in pg.get_attribute('[data-tool="rocket"]', 'class'))

    # ---- challenge with wires survives a share link
    fresh(pg); level(pg, 5)
    pg.click('#btn-share'); pg.wait_for_timeout(300); link = pg.input_value('#share-link'); pg.click('#share-close')
    f2 = br.new_context(viewport={'width': 1280, 'height': 800}).new_page()
    f2.goto(link.replace(BASE + '/', BASE + '/?debug')); f2.wait_for_timeout(600)
    check('shared challenge keeps its wires, locks and blocked tools',
          f2.evaluate("(()=>{const s=window.__physix.state.scene; return s.wires.length===2 && s.wires.every(w=>w.locked) && s.blockedTools.includes('rocket') && s.level==='buttoncar'})()"))

    # ---- tutorial
    pg.goto(URL); pg.evaluate("localStorage.clear()"); pg.goto(URL); pg.wait_for_timeout(400)
    pg.click('#welcome-start'); pg.wait_for_timeout(200)
    steps = [pg.inner_text('#coach-text')]
    first_target = pg.evaluate("document.querySelector('.coach-target')?.dataset.group")
    pg.click('[data-group="shapes"]'); pg.click('[data-tool="circle"]'); pg.wait_for_timeout(300); steps.append(pg.inner_text('#coach-text'))
    pg.mouse.click(500, 250); pg.wait_for_timeout(300); steps.append(pg.inner_text('#coach-text'))
    pg.click('#btn-play'); pg.wait_for_timeout(600); steps.append(pg.inner_text('#coach-text'))
    pg.click('#btn-stop'); pg.wait_for_timeout(300); steps.append(pg.inner_text('#coach-text'))
    pg.click('[data-group="structures"]'); pg.click('[data-tool="pen"]'); drag(pg, [(420, 350), (620, 520)], 6); pg.wait_for_timeout(300); steps.append(pg.inner_text('#coach-text'))
    pg.click('#btn-play'); pg.wait_for_timeout(400); steps.append(pg.inner_text('#coach-text'))
    pg.click('#coach-done'); pg.goto(URL); pg.wait_for_timeout(300)
    check('tour: 7 steps in order, points into the tool groups, not offered again', len(set(steps)) == 7 and 'builder' in steps[-1]
          and first_target == 'shapes' and not pg.is_visible('#welcome'), (steps[-1][:30], first_target))
    pg.click('#project-list .card.new'); view(pg, 'btn-help'); pg.wait_for_timeout(200)
    check('View › Take the tour again starts it', pg.is_visible('#coach')); pg.click('#coach-skip')

    # ---- learn guides
    pg.click('#btn-home'); pg.click('[data-guide="linkage"]'); pg.wait_for_timeout(200)
    t1 = pg.inner_text('#coach-text'); pg.click('#coach-next'); t2 = pg.inner_text('#coach-text')
    tgt = pg.evaluate("document.querySelector('.coach-target')?.dataset.group")
    pg.click('#coach-back')
    check('a guide opens its world and steps through with Next / Back', 'linkage' in t1 and 'Rod' in t2 and tgt == 'mechanical'
          and pg.inner_text('#coach-text') == t1 and scene(pg, "s.bodies.length") == 2)
    pg.click('#coach-skip')
    check('closing a guide hides it', not pg.is_visible('#coach'))
    pg.click('#btn-home'); pg.click('[data-guide="keys"]'); pg.wait_for_timeout(200)
    check('the "Drive with the keys" guide opens a car to give keys', 'keys' in pg.inner_text('#coach-text') and scene(pg, "s.joints.filter(j => j.kind === 'motor').length") == 2)
    pg.click('#coach-skip')

    # ---- graph + forces
    fresh(pg, 'pool')
    tool(pg, '2'); pg.mouse.click(420, 180); tool(pg, '1'); pg.mouse.click(420, 180); pg.click('[data-act="graph"]'); view(pg, 'btn-forces')
    pg.keyboard.press(' '); pg.wait_for_timeout(2500)
    pts = pg.evaluate("window.__physix.state.graphData.length")
    check('graph records speed and height while playing', pts > 20 and 'speed' in pg.inner_text('#graph-values'), pts)
    check('forces legend shows while playing', pg.is_visible('#forces-legend'))
    has_water = pg.evaluate("[...window.__physix.physics.forceLog.values()].some(f=>Math.abs(f.water.y)>0)")
    check('water forces are measured for the arrows', has_water)
    pg.keyboard.press('Escape')

    # ---- materials and wind (Lab example)
    fresh(pg, 'lab'); pg.keyboard.press(' ')
    peak = {'rubber': 0, 'normal': 0}
    for i in range(30):
        pg.wait_for_timeout(100)
        if i > 12:
            r = pg.evaluate("""(()=>{const o={}; for (const b of window.__physix.physics.order){const s=b.getUserData();
              if(s.kind==='circle'&&(s.material==='rubber'||s.material==='normal')&&s.x>5) o[s.material]=b.getPosition().y;} return o})()""")
            for k in peak: peak[k] = max(peak[k], r.get(k, 0))
    lab = pg.evaluate("""(()=>{const {physics}=window.__physix;
      let sticks=0; for (let j=physics.world.getJointList(); j; j=j.getNext()) if (j.getUserData()?.kind==='sticky') sticks++;
      const light = physics.order.find(b=>b.getUserData().material==='light'), heavy = physics.order.find(b=>b.getUserData().material==='heavy');
      return { shards: physics.order.filter(b=>b.getUserData().kind==='shard').length,
               metals: physics.order.filter(b=>b.getUserData().material==='metal').map(b=>{const p=b.getPosition(); return Math.hypot(p.x+2,p.y-2.4)}),
               sticks, lightY: light.getPosition().y, heavyY: heavy.getPosition().y }; })()""")
    check('glass shatters into shards when it falls', lab['shards'] >= 6, lab['shards'])
    check('magnet pulls metal in', max(lab['metals']) < 2.2, [round(m, 2) for m in lab['metals']])
    check('sticky ball glues itself on', lab['sticks'] >= 1)
    check('wind lifts light things, not heavy ones', lab['lightY'] > 4 and lab['heavyY'] < 1, f"{lab['lightY']:.1f} / {lab['heavyY']:.1f}")
    check('rubber bounces higher than normal', peak['rubber'] > peak['normal'] + 1, {k: round(v, 2) for k, v in peak.items()})
    pg.keyboard.press('Escape'); pg.wait_for_timeout(1500)
    check('Stop brings the glass back whole', pg.evaluate("window.__physix.physics.order.some(b=>b.getUserData().material==='glass' && b.getUserData().kind==='box')"))

    # ---- wind tool + direction
    fresh(pg, 'empty')
    tool(pg, 'v'); drag(pg, [(500, 300), (800, 500)])
    tool(pg, '1'); pg.mouse.click(650, 400); pg.click('[data-act="wind-left"]')
    check('wind tool + direction buttons', scene(pg, "s.bodies.find(b=>b.kind==='wind').dir") == 'left')
    material(pg, 'glass'); tool(pg, '3'); pg.mouse.click(400, 200)
    check('new shapes take the material colour', scene(pg, "s.bodies.find(b=>b.kind==='box').color") == '#81d4fa')

    # ---- a broken glass hero cannot win (its shards don't count)
    fresh(pg, 'empty')
    pg.evaluate("""(()=>{const s=window.__physix.state.scene;
      s.bodies.push({id:'h',kind:'box',x:0,y:9,angle:0.3,w:1.2,h:1.2,fixed:false,material:'glass',color:'#81d4fa',hero:true});
      s.bodies.push({id:'g',kind:'goal',x:2.5,y:1,angle:0,w:2,h:2,fixed:true,material:'normal',color:'#6bcb77'});
      localStorage.setItem('physix.scene.v1', JSON.stringify(s));})()""")
    pg.goto(URL); pg.wait_for_timeout(300); pg.keyboard.press(' '); pg.wait_for_timeout(3500)
    broke = pg.evaluate("!window.__physix.physics.bodies.has('h')")
    check('a broken glass hero does not win', broke and not pg.is_visible('#win'), f'broke={broke}')
    pg.keyboard.press('Escape')

    # ---- share keeps wind direction and materials
    fresh(pg, 'lab'); pg.click('#btn-share'); pg.wait_for_timeout(300); link = pg.input_value('#share-link'); pg.click('#share-close')
    f3 = br.new_context(viewport={'width': 1280, 'height': 800}).new_page()
    f3.goto(link.replace(BASE + '/', BASE + '/?debug')); f3.wait_for_timeout(600)
    check('shared world keeps wind and new materials', f3.evaluate("(()=>{const s=window.__physix.state.scene; return s.bodies.some(b=>b.kind==='wind'&&b.dir==='up') && ['glass','metal','magnet','sticky','rubber'].every(m=>s.bodies.some(b=>b.material===m))})()"))

    # ---- 🧩 parts: picker, placing, groups
    fresh(pg, 'empty')
    tool(pg, 'p'); pg.wait_for_timeout(400)
    check('parts picker shows 19 parts with drawn pictures', pg.locator('.part-card').count() == 19 and pg.locator('.part-card canvas[data-drawn]').count() == 19)
    pg.locator('[data-part="car"]').click(); pg.mouse.click(400, 630)
    car = scene(pg, "(()=>{const g=s.bodies.find(b=>b.group).group; return {n:s.bodies.filter(b=>b.group===g).length, motors:s.joints.filter(j=>j.kind==='motor').length}})()")
    check('placing a car adds one grouped machine', car == {'n': 5, 'motors': 2}, car)
    pos = lambda: scene(pg, "s.bodies.filter(b=>b.group).map(b=>[+b.x.toFixed(2), +b.y.toFixed(2), +(b.angle||0).toFixed(3)])")
    p0 = pos(); tool(pg, '1'); drag(pg, [(400, 568), (520, 508)])
    p1 = pos()
    moved = [(round(b[0]-a[0], 1), round(b[1]-a[1], 1)) for a, b in zip(p0, p1)]
    check('dragging a part moves the whole machine', len(set(moved)) == 1 and moved[0][0] > 2, moved)
    pg.click('[data-act="rotl"]'); p2 = pos()
    check('turning a part turns every piece around its middle', all(abs(b[2] - a[2] - 0.262) < 0.01 for a, b in zip(p1, p2)) and p2[1][:2] != p1[1][:2])
    pg.click('[data-act="copy"]')
    check('copy makes a second machine with its motors', scene(pg, "[s.bodies.filter(b=>b.group).length, s.joints.filter(j=>j.kind==='motor').length, new Set(s.bodies.map(b=>b.group).filter(Boolean)).size]") == [10, 4, 2])
    pg.click('[data-act="ungroup"]')
    check('take apart ungroups the pieces', scene(pg, "s.bodies.filter(b=>b.group).length") == 5)
    pg.click('[data-act="delete"]')
    check('deleting a piece of a taken-apart machine deletes only that piece', scene(pg, "s.bodies.length") == 10)
    tool(pg, 'e')
    first_group_body = pg.evaluate("(()=>{const {state,physics,cam}=window.__physix; const b=state.scene.bodies.find(b=>b.group&&b.kind==='poly'); const r=document.getElementById('canvas').getBoundingClientRect(); return [r.left + r.width/2 + (b.x-cam.x)*cam.scale, r.top + r.height/2 - (b.y-cam.y)*cam.scale]})()")
    motors_before = scene(pg, "s.joints.filter(j=>j.kind==='motor').length")
    pg.mouse.click(*first_group_body)
    check('erasing a part erases the whole machine', scene(pg, "s.bodies.filter(b=>b.group).length") == 0 and scene(pg, "s.joints.filter(j=>j.kind==='motor').length") == motors_before - 2)
    # bridge: background pins follow when the bridge is moved
    fresh(pg, 'empty'); tool(pg, 'p'); pg.locator('[data-part="bridge"]').click(); pg.mouse.click(640, 630)
    a0 = scene(pg, "s.joints.filter(j=>!j.a||!j.b).map(j=>j.a?j.lb:j.la).map(p=>[+p.x.toFixed(2),+p.y.toFixed(2)])")
    tool(pg, '1'); drag(pg, [(660, 510), (720, 470)])
    a1 = scene(pg, "s.joints.filter(j=>!j.a||!j.b).map(j=>j.a?j.lb:j.la).map(p=>[+p.x.toFixed(2),+p.y.toFixed(2)])")
    check('moving a bridge takes its background pins along', a0 != a1 and abs((a1[0][0]-a0[0][0]) - (a1[1][0]-a0[1][0])) < 0.01, [a0, a1])
    # each machine does its job
    jobs = {
        'car': ("s.material==='normal'&&s.kind==='box'", 'x', 3),
        'rocketship': ("s.kind==='box'", 'y', 2),
        'catapult': ("s.kind==='circle'", 'x', 5),
        'crane': ("s.material==='metal'", 'y', 0.5),
        'windmill': ("s.material==='light'", 'a', 1),
    }
    for pid, (cond, axis, need) in jobs.items():
        fresh(pg, 'empty'); tool(pg, 'p'); pg.locator(f'[data-part="{pid}"]').click(); pg.mouse.click(640, 630)
        get = f"(()=>{{const b=window.__physix.physics.order.find(b=>{{const s=b.getUserData(); return s.group && ({cond})}}); const p=b.getPosition(); return {{x:p.x, y:p.y, a:b.getAngle()}}}})()"
        v0 = pg.evaluate(get); pg.keyboard.press(' ')
        if pid == 'car': pg.keyboard.down('ArrowRight')  # the car drives with the arrow keys
        pg.wait_for_timeout(2500); v1 = pg.evaluate(get)
        if pid == 'car': pg.keyboard.up('ArrowRight')
        pg.keyboard.press('Escape')
        change = abs(v1[axis] - v0[axis])
        check(f'part "{pid}" works when played', change > need, round(change, 1))
    # share keeps parts as parts
    fresh(pg, 'empty'); tool(pg, 'p'); pg.locator('[data-part="windmill"]').click(); pg.mouse.click(640, 630)
    pg.click('#btn-share'); pg.wait_for_timeout(300); link = pg.input_value('#share-link'); pg.click('#share-close')
    f4 = br.new_context(viewport={'width': 1280, 'height': 800}).new_page()
    f4.goto(link.replace(BASE + '/', BASE + '/?debug')); f4.wait_for_timeout(600)
    check('shared machines stay grouped and keep their see-through pieces', f4.evaluate("(()=>{const s=window.__physix.state.scene; const g=s.bodies.filter(b=>b.group); return g.length===3 && g.every(b=>b.noCollide)})()"))

    # ---- ⬚ select several things, act on them, ⭐ save as a part
    fresh(pg, 'empty')
    tool(pg, '3'); pg.mouse.click(500, 600); pg.mouse.click(560, 600); tool(pg, '2'); pg.mouse.click(530, 540); pg.mouse.click(900, 600)
    tool(pg, '8'); pg.mouse.click(500, 600); pg.mouse.click(560, 600)
    tool(pg, 'q'); drag(pg, [(450, 480), (620, 630)], 5)
    check('box-select picks what is inside (not the ball outside)', pg.evaluate("window.__physix.state.multi.size") == 3)
    xs = lambda: scene(pg, "s.bodies.filter(b=>b.kind!=='ground').map(b=>+b.x.toFixed(2))")
    x0 = xs(); drag(pg, [(530, 540), (650, 500)]); x1 = xs()
    d = [round(b - a, 2) for a, b in zip(x0, x1)]
    check('dragging one picked thing moves all picked things', max(d[:3]) - min(d[:3]) < 0.02 and d[0] > 2 and d[3] == 0, d)
    pg.mouse.click(900, 600); check('tapping an un-picked thing adds it', pg.evaluate("window.__physix.state.multi.size") == 4)
    pg.mouse.click(900, 600); check('tapping a picked thing takes it out', pg.evaluate("window.__physix.state.multi.size") == 3)
    material(pg, 'glass')
    check('Stuff buttons change every picked thing', scene(pg, "s.bodies.filter(b=>b.material==='glass').length") == 3)
    pg.click('[data-act="copy"]')
    check('copying a selection copies the glue too', scene(pg, "[s.bodies.length, s.joints.filter(j=>j.kind==='glue').length]") == [8, 2])
    pg.click('[data-act="delete"]')
    check('deleting a selection deletes all of it', scene(pg, "s.bodies.length") == 5)
    tool(pg, 'q'); drag(pg, [(450, 440), (820, 630)], 5); pg.click('[data-act="group"]')
    check('make one machine groups the picked things', scene(pg, "new Set(s.bodies.filter(b=>b.group).map(b=>b.group)).size") == 1)
    pg.click('[data-act="savepart"]'); pg.fill('#savepart-name', 'Test robot'); pg.click('#savepart-ok')
    saved = pg.evaluate("JSON.parse(localStorage.getItem('physix.myparts.v1'))")
    check('save as part stores it with its glue', len(saved) == 1 and saved[0]['title'] == 'Test robot' and len(saved[0]['pieces']['joints']) == 1)
    pg.goto(URL); pg.wait_for_timeout(300); pg.locator('#project-list .card[data-project]').first.click(); pg.wait_for_timeout(100); align_cam(pg)
    check('after a reload the project still has the machine', scene(pg, "s.bodies.filter(b=>b.group).length") == 3)
    tool(pg, 'p'); pg.wait_for_timeout(300)
    check('my parts show up in the parts picker after a reload', pg.locator('#mypart-list .part-card canvas[data-drawn]').count() == 1)
    pg.locator('#mypart-list .part-card').first.click(); n0 = scene(pg, "s.bodies.length"); pg.mouse.click(1000, 630)
    check('placing my part adds a fresh grouped copy', scene(pg, "s.bodies.length") == n0 + 3 and scene(pg, "new Set(s.bodies.map(b=>b.group).filter(Boolean)).size") == 2)
    tool(pg, 'p'); pg.wait_for_timeout(200)
    pg.once('dialog', lambda dlg: dlg.accept())
    pg.locator('#mypart-list .part-card .del').first.click(); pg.wait_for_timeout(200)
    check('my part can be deleted', pg.evaluate("JSON.parse(localStorage.getItem('physix.myparts.v1')).length") == 0 and pg.is_hidden('#mypart-section'))
    pg.click('#parts-close')

    # ---- 📐 snap, 📏 line up / spread, arrow keys
    fresh(pg, 'empty')
    view(pg, 'btn-snap')
    tool(pg, '3'); pg.mouse.click(503, 597); pg.mouse.click(611, 553); pg.mouse.click(733, 488); pg.mouse.click(905, 590)
    boxes = lambda: scene(pg, "s.bodies.filter(b=>b.kind==='box').map(b=>[b.x,b.y])")
    check('snap puts new boxes on the ½ m grid', all((x * 2) % 1 == 0 and (y * 2) % 1 == 0 for x, y in boxes()), boxes())
    pg.keyboard.down('Alt'); pg.mouse.click(803, 401); pg.keyboard.up('Alt')
    check('holding Alt places freely', (boxes()[-1][0] * 2) % 1 != 0 or (boxes()[-1][1] * 2) % 1 != 0, boxes()[-1])
    pg.keyboard.press('Control+z')
    tool(pg, '1'); drag(pg, [(503, 597), (547, 571)])
    check('snap moves things onto the grid', all((v * 2) % 1 == 0 for v in boxes()[0]), boxes()[0])
    tool(pg, 'q'); drag(pg, [(430, 380), (960, 630)], 5); pg.click('[data-act="align"]')
    pg.click('[data-act="al-bottom"]')
    check('⤓ Bottom puts everything on the same floor', len({round(y, 3) for _, y in boxes()}) == 1, boxes())
    pg.click('[data-act="sp-x"]')
    xs = sorted(x for x, _ in boxes()); gaps = [round(xs[i + 1] - xs[i], 3) for i in range(len(xs) - 1)]
    check('↔ Spread makes equal gaps', len(set(gaps)) == 1, gaps)
    y0 = boxes()[0][1]; pg.keyboard.press('ArrowUp')
    check('arrow key nudges by one grid step with snap on', abs(boxes()[0][1] - y0 - 0.5) < 1e-6)
    view(pg, 'btn-snap'); x0 = boxes()[0][0]; pg.keyboard.press('ArrowRight'); pg.keyboard.press('Shift+ArrowRight')
    check('arrow keys nudge 0.1 m, Shift 1 m', abs(boxes()[0][0] - x0 - 1.1) < 1e-6)
    view(pg, 'btn-snap'); pg.goto(URL); pg.wait_for_timeout(300)
    check('snap setting is remembered', 'on' in (pg.get_attribute('#btn-snap', 'class') or ''))
    # a machine counts as one thing when lining up
    fresh(pg, 'empty'); tool(pg, 'p'); pg.locator('[data-part="car"]').click(); pg.mouse.click(420, 630)
    tool(pg, '3'); pg.mouse.click(800, 450)
    tool(pg, 'q'); drag(pg, [(330, 380), (900, 640)], 5); pg.click('[data-act="align"]'); pg.click('[data-act="al-bottom"]')
    car = scene(pg, "(()=>{const g=s.bodies.filter(b=>b.group); return g.map(b=>+b.y.toFixed(2))})()")
    box_bottom = scene(pg, "(()=>{const b=s.bodies.find(b=>b.kind==='box'&&!b.group); return +(b.y-b.h/2).toFixed(2)})()")
    wheel_bottom = scene(pg, "(()=>{const w=s.bodies.filter(b=>b.group&&b.kind==='circle'); return +(w[0].y-w[0].r).toFixed(2)})()")
    check('lining up keeps a machine in one piece', car[0] == car[1] and abs(box_bottom - wheel_bottom) < 0.01, [car, box_bottom, wheel_bottom])

    # ---- a windmill built by hand: tower (stuck) + blade + motor, then a second blade glued across
    fresh(pg, 'empty')
    W = lambda x, y: pg.evaluate(f"(()=>{{const {{cam}}=window.__physix; const r=document.getElementById('canvas').getBoundingClientRect(); return [r.left + r.width/2 + ({x}-cam.x)*cam.scale, r.top + r.height/2 - ({y}-cam.y)*cam.scale]}})()")
    dragw = lambda a, b: drag(pg, [tuple(W(*a)), tuple(W(*b))], 5)
    tool(pg, '3'); dragw((-0.25, 0), (0.25, 6))
    tool(pg, '1'); pg.mouse.click(*W(0, 3)); pg.click('[data-act="fixed"]'); pg.keyboard.press('Escape'); material(pg, 'light')
    tool(pg, '3'); dragw((-2.5, 5.85), (2.5, 6.15))
    tool(pg, '7'); pg.mouse.click(*W(0, 6))
    tool(pg, '3'); dragw((-0.15, 3.5), (0.15, 8.5))
    tool(pg, '8'); pg.mouse.click(*W(0.05, 6.05))
    pg.keyboard.press(' '); pg.wait_for_timeout(2500)
    spins = pg.evaluate("window.__physix.physics.order.filter(b=>b.getUserData().material==='light').map(b=>b.getAngle())"); pg.keyboard.press('Escape')
    check('hand-built 4-blade windmill turns freely past its tower', len(spins) == 2 and all(abs(a) > 8 for a in spins), [round(a, 1) for a in spins])
    # snapped thin boxes stay thin
    fresh(pg, 'empty'); view(pg, 'btn-snap'); tool(pg, '3'); dragw((-2.5, 2), (2.5, 2.2))
    check('with snap a thin drag makes a ½ m thin box', scene(pg, "(()=>{const b=s.bodies.find(b=>b.kind==='box'); return [b.w, b.h]})()") == [5, 0.5])

    # ---- letter shortcuts
    fresh(pg, 'empty')
    got = {}
    for k in ['m', 's', 'd', 'b', 't', 'n', '1', 'q', '3', '4']:
        pg.keyboard.press(k); got[k] = pg.evaluate("window.__physix.state.tool")
    check('shortcut keys M S D B (and T, N, old numbers)', got == {'m': 'hand', 's': 'select', 'd': 'draw', 'b': 'box', 't': 'star', 'n': 'button', '1': 'hand', 'q': 'select', '3': 'box', '4': 'draw'}, got)

    # ---- 🌳 Inspector
    fresh(pg, 'car')
    pg.keyboard.press('i'); pg.wait_for_timeout(200)
    txt = pg.inner_text('#tree-body')
    check('I opens the Inspector with a tree of shapes and constraints', pg.is_visible('#tree') and '🌍 World' in txt and 'Motor' in txt and 'Ball' in txt, txt[:120])
    pg.locator('#tree .node.pickable', has_text='Box').first.click(); pg.wait_for_timeout(150)
    sel = pg.evaluate("window.__physix.state.selectedId"); pick = pg.evaluate("window.__physix.state.treePick")
    check('clicking a tree row selects it on the canvas', sel and pick['id'] == sel, (sel, pick))
    inp = pg.locator('#tree-details input[data-edit="body.x"]'); inp.fill('4.25'); inp.press('Enter'); pg.wait_for_timeout(150)
    x = scene(pg, f"s.bodies.find(b=>b.id==='{sel}').x")
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(100)
    x2 = scene(pg, f"s.bodies.find(b=>b.id==='{sel}').x")
    check('Inspector edits X and it can be undone', x == 4.25 and x2 != 4.25, (x, x2))
    pg.locator('#tree .node.pickable', has_text='Motor').first.click(); pg.wait_for_timeout(100)
    pg.keyboard.press(' '); pg.wait_for_timeout(1200)
    live = pg.inner_text('#tree-details')
    check('Inspector shows live joint force and turning while playing', 'Pull / push' in live and 'rpm' in live, live[-160:])
    pg.keyboard.press('Escape'); pg.keyboard.press('i')
    check('I closes the Inspector', not pg.is_visible('#tree'))
    warns = pg.evaluate("""(() => { const P = window.__physix, out = {};
      for (const l of P.LEVELS) { P.setScene(l.make()); const w = P.checks().filter(c => c.level === 'warn'); if (w.length) out['level ' + l.id] = w.map(c => c.text); }
      for (const part of P.PARTS) { const s = P.emptyScene(), r = P.buildPart(part.id, 0, 3); s.bodies.push(...r.bodies); s.joints.push(...r.joints); s.thrusters = r.thrusters; s.wires = r.wires;
        P.setScene(s); const w = P.checks().filter(c => c.level === 'warn'); if (w.length) out['part ' + part.id] = w.map(c => c.text); }
      return out; })()""")
    check('no false warnings for any level or ready-made part', not warns, warns)
    for t in ['car', 'dominoes', 'pool', 'lab', 'cradle']:
        example(pg, t); pg.wait_for_timeout(50)
        w = pg.evaluate("window.__physix.checks().filter(c => c.level === 'warn').map(c => c.text)")
        if w: warns[t] = w
    check('no false warnings for any example', not warns, warns)
    found = pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene(), id = (n) => 'x' + n;
      const B = (n, x, y, fixed) => ({ id: id(n), kind: 'box', x, y, angle: 0, w: 2, h: 2, fixed: !!fixed, material: 'normal', color: '#f00' });
      s.bodies.push(B(1, 0, 3), B(2, 0.5, 3.2), B(3, -6, 3, true), B(4, -9, 3, true), { id: 'x5', kind: 'circle', x: 6, y: 3, angle: 0, r: 0.5, material: 'normal', color: '#0f0' });
      s.joints.push({ id: 'j1', kind: 'glue', a: 'x3', la: { x: 0, y: 0 }, b: 'x4', lb: { x: 0, y: 0 } }, { id: 'j2', kind: 'hinge', a: 'x5', la: { x: 3, y: 3 }, b: null, lb: { x: 9, y: 6 } },
        { id: 'j3', kind: 'spring', a: 'x1', la: { x: 0, y: 0 }, b: 'x5', lb: { x: -6, y: 0 } });
      s.thrusters = [{ id: 'r1', body: 'x3', local: { x: 0, y: 0 }, dir: { x: 0, y: 1 }, power: 1 }];
      P.setScene(s); return P.checks().filter(c => c.level === 'warn').map(c => c.sel.id).sort(); })()""")
    check('Checks find stuck joints, pins in the air, short springs, rockets on stuck shapes and overlaps', found == sorted(['j1', 'j2', 'j3', 'r1', 'x1']), found)
    pg.keyboard.press('i'); pg.click('[data-tab=checks]'); pg.wait_for_timeout(100)
    badge = pg.inner_text('#tree-badge'); pg.locator('#tree .check', has_text='overlap').first.click(); pg.wait_for_timeout(100)
    check('Checks tab has a problem count and jumps to the problem', badge == '5' and pg.evaluate("window.__physix.state.selectedId") == 'x1', badge)
    pg.keyboard.press('i')

    # ---- 🦴 rods and linkages
    fresh(pg)
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'base', kind: 'box', x: 1.5, y: 2, angle: 0, w: 5, h: 1, fixed: true, material: 'normal', color: '#8d6e63' });
      P.setScene(s); P.cam.x = 1.5; P.cam.y = 4; })()""")
    pg.wait_for_timeout(100)
    def W(x, y):
        return pg.evaluate(f"""(() => {{ const c = document.getElementById('canvas'), r = c.getBoundingClientRect(), cam = window.__physix.cam;
          return [r.left + r.width/2 + ({x} - cam.x)*cam.scale, r.top + r.height/2 - ({y} - cam.y)*cam.scale]; }})()""")
    tool(pg, 'l')
    drag(pg, [W(0, 2.1), W(0, 2.6), W(0, 3.1)])
    drag(pg, [W(0.05, 3.12), W(1.5, 3.6), W(3, 4.1)])
    drag(pg, [W(3.04, 4.07), W(3, 3.0), W(3, 2.1)])
    pins = scene(pg, "s.joints.map(j => (j.a || 'bg') + '>' + j.b)")
    rods = scene(pg, "s.bodies.filter(b => b.rod).map(b => b.id)")
    check('L picks 🦴 Rod; rod ends pin to shapes and snap onto other rods\' holes',
          len(rods) == 3 and len(pins) == 4 and sum(1 for x in pins if x.startswith('base>')) == 2, pins)
    tool(pg, '7'); pg.mouse.click(*W(0, 2.1)); pg.wait_for_timeout(100)
    check('⚙️ Motor on a rod pin turns that pin into a motor', scene(pg, "s.joints.map(j => j.kind).sort().join()") == 'hinge,hinge,hinge,motor')
    tool(pg, 'm'); pg.mouse.click(*W(3, 3.5)); pg.wait_for_timeout(100)
    pg.click('#inspector [data-act="pen"]'); pg.wait_for_timeout(100)
    check('✏️ Pen goes where the rod was tapped', scene(pg, f"s.bodies.find(b => b.id === '{rods[2]}').pen") is not None)
    tool(pg, 'k'); pg.mouse.click(*W(1.5, 3.6)); pg.wait_for_timeout(100)
    penAt = scene(pg, f"s.bodies.find(b => b.id === '{rods[1]}').pen")
    check('K picks the ✏️ Pen tool in the toolbar; tapping a rod puts a pen there', pg.locator('[data-tool="marker"]').count() == 1 and penAt is not None and abs(penAt['x']) < 0.2, penAt)
    pg.mouse.click(*W(1.5, 3.6)); pg.wait_for_timeout(100)
    check('tapping the pen again takes it off', scene(pg, f"s.bodies.find(b => b.id === '{rods[1]}').pen") is None)
    tool(pg, 'm')
    pg.keyboard.press(' ')
    angles = []
    for _ in range(8):
        pg.wait_for_timeout(500)
        angles.append(pg.evaluate(f"window.__physix.physics.bodies.get('{rods[0]}').getAngle()"))
    pen = pg.evaluate("[...window.__physix.state.pens.values()].map(t => t.points.length)")
    check('the hand-built linkage turns all the way round and the pen draws', max(angles) - min(angles) > 6.2 and pen and pen[0] > 30, (round(max(angles) - min(angles), 1), pen))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    check('Stop clears pen lines', pg.evaluate("window.__physix.state.pens.size") == 0)
    pg.keyboard.press('i'); pg.wait_for_timeout(100)
    check('Inspector lists rods', '🦴 Rod' in pg.inner_text('#tree-body')); pg.keyboard.press('i')
    pg.click('#btn-share'); pg.wait_for_timeout(300); link = pg.input_value('#share-link'); pg.click('#share-close')
    friend.goto(link.replace(BASE + '/', BASE + '/?debug')); friend.wait_for_timeout(600)
    check('rods and pens survive a share link', friend.evaluate(f"(()=>{{const s={SCENE};return s.bodies.filter(b=>b.rod).length === 3 && s.bodies.some(b=>b.pen)}})()"))

    def run_part(pid, secs):
        fresh(pg)
        pg.evaluate(f"""(() => {{ const P = window.__physix, s = P.emptyScene(), r = P.buildPart('{pid}', 0, 0);
          s.bodies.push(...r.bodies); s.joints.push(...r.joints); P.setScene(s); }})()""")
        pg.wait_for_timeout(100); pg.keyboard.press(' ')
        out = []
        for _ in range(secs * 2):
            pg.wait_for_timeout(500)
            out.append(pg.evaluate("""(() => { const P = window.__physix, ph = P.physics, s = P.state.scene;
              return s.bodies.filter(b => !b.fixed && b.kind !== 'ground').map(b => { const q = ph.bodies.get(b.id); return q ? [q.getPosition().x, q.getPosition().y, q.getAngle()] : null; }); })()"""))
        pens = pg.evaluate("[...window.__physix.state.pens.values()].map(t => t.points.length)")
        pg.keyboard.press('Escape')
        return out, pens
    out, pens = run_part('walker', 4 if QUICK else 10)
    xs = [o[0][0] for o in out]; ys = [o[0][1] for o in out]; tilt = max(abs(o[0][2]) for o in out)
    check('🦀 Strandbeest walks without falling over', xs[-1] - xs[0] > (3 if QUICK else 10) and min(ys) > 2.5 and tilt < 0.3 and pens and pens[0] > 50,
          (round(xs[-1] - xs[0], 1), round(min(ys), 2), round(tilt, 2), pens))
    out, pens = run_part('fourbar', 4)
    check('🦾 Four-bar linkage: the rocker swings and the pen draws the coupler curve', pens and pens[0] > 40, pens)
    out, _ = run_part('piston', 4)
    px = [o[-1][0] for o in out if o and o[-1]]   # the piston is the last moving piece
    check('🔧 Piston slides back and forth in its cylinder', max(px) - min(px) > 1.2 and max(px) < 4.2, (round(min(px), 2), round(max(px), 2)))

    # ---- moving joints after placing them
    fresh(pg)
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      const B = (id, x, y, fixed) => ({ id, kind: 'box', x, y, angle: 0, w: 1, h: 1, fixed: !!fixed, material: 'normal', color: '#f80' });
      s.bodies.push(B('A', -3, 4, true), B('Bx', 0, 2), B('C', 3, 4, true), { id: 'ball', kind: 'circle', x: -3, y: 1.5, angle: 0, r: 0.5, fixed: false, material: 'normal', color: '#0af' });
      s.bodies.push({ id: 'R', kind: 'box', rod: true, x: 1.5, y: 6, angle: 0, w: 3.3, h: 0.3, fixed: false, material: 'normal', color: '#999' });
      s.joints.push({ id: 'rope1', kind: 'rope', a: 'A', la: { x: 0, y: -0.5 }, b: 'Bx', lb: { x: 0, y: 0.5 } });
      s.joints.push({ id: 'pin1', kind: 'hinge', a: null, la: { x: -3, y: 1.5 }, b: 'ball', lb: { x: 0, y: 0 } });
      s.joints.push({ id: 'mot', kind: 'motor', a: 'C', la: { x: 0, y: 2 }, b: 'R', lb: { x: 1.5, y: 0 }, speed: -6 });
      s.joints.push({ id: 'rp', kind: 'hinge', a: null, la: { x: 0, y: 6 }, b: 'R', lb: { x: -1.5, y: 0 } });
      P.setScene(s); P.cam.x = 0; P.cam.y = 4; })()""")
    pg.wait_for_timeout(100)
    def W2(x, y):
        return pg.evaluate(f"""(() => {{ const c = document.getElementById('canvas'), r = c.getBoundingClientRect(), cam = window.__physix.cam;
          return [r.left + r.width/2 + ({x} - cam.x)*cam.scale, r.top + r.height/2 - ({y} - cam.y)*cam.scale]; }})()""")
    J = lambda jid: scene(pg, f"s.joints.find(j => j.id === '{jid}')")
    tool(pg, 'm')
    pg.mouse.click(*W2(0, 2.5)); pg.wait_for_timeout(80)
    check('a tap on a rope end that sits on a shape picks the rope', pg.evaluate("window.__physix.state.selectedJointId") == 'rope1')
    drag(pg, [W2(0, 2.5), W2(1.5, 3), W2(3, 3.5)])
    check('drag a rope end onto another shape re-attaches it', J('rope1')['b'] == 'C' and J('rope1')['a'] == 'A', J('rope1'))
    pg.mouse.click(*W2(3, 3.5)); pg.wait_for_timeout(80)
    drag(pg, [W2(3, 3.5), W2(2, 5.5), W2(1, 7.5)])
    check('drag a rope end into empty space hangs it from the background', J('rope1')['b'] is None and abs(J('rope1')['lb']['y'] - 7.5) < 0.1, J('rope1'))
    drag(pg, [W2(-3, 1.5), W2(-3.2, 2.5), W2(-3.5, 3)])
    ball = scene(pg, "s.bodies.find(b => b.id === 'ball')")
    check('dragging a pinned ball by its pin moves the ball (not the pin)', abs(ball['x'] + 3.5) < 0.1 and J('pin1')['b'] == 'ball', ball)
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(80)
    pg.mouse.click(*W2(-3, 1.5)); pg.wait_for_timeout(80)
    drag(pg, [W2(-3, 1.5), W2(-1.5, 1.8), W2(0, 2)])
    check('drag a pin onto another shape moves it there', J('pin1')['b'] == 'Bx', J('pin1'))
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(100)
    check('moving a joint can be undone', J('pin1')['b'] == 'ball')
    pg.mouse.click(*W2(1.0, 6)); pg.wait_for_timeout(100)
    drag(pg, [W2(3, 6), W2(3, 5), W2(3, 3.8)])
    rodb = scene(pg, "s.bodies.find(b => b.id === 'R')")
    ex = rodb['x'] - (rodb['w'] - rodb['h']) / 2 * math.cos(rodb['angle']); ey = rodb['y'] - (rodb['w'] - rodb['h']) / 2 * math.sin(rodb['angle'])
    check('drag a rod end handle: rod stretches, its motor goes along, the other end stays pinned',
          J('mot') and J('mot')['kind'] == 'motor' and J('mot')['a'] == 'C' and abs(ex) < 0.05 and abs(ey - 6) < 0.05 and abs(rodb['w'] - 0.3 - 3.72) < 0.1, (J('mot'), round(ex, 2), round(ey, 2)))

    # ---- ⚙️ gears
    fresh(pg)
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'board', kind: 'box', x: 0.5, y: 3, angle: 0, w: 8, h: 5, fixed: true, material: 'normal', color: '#d7ccc8' });
      P.setScene(s); P.cam.x = 0.5; P.cam.y = 3; })()""")
    pg.wait_for_timeout(100)
    def G(x, y):
        return pg.evaluate(f"""(() => {{ const c = document.getElementById('canvas'), r = c.getBoundingClientRect(), cam = window.__physix.cam;
          return [r.left + r.width/2 + ({x} - cam.x)*cam.scale, r.top + r.height/2 - ({y} - cam.y)*cam.scale]; }})()""")
    def make_gear(x, y):
        tool(pg, '2'); pg.mouse.click(*G(x, y)); pg.wait_for_timeout(80)
        tool(pg, 'm'); pg.mouse.click(*G(x, y)); pg.wait_for_timeout(80)
        pg.click('#inspector [data-act="gear"]'); pg.wait_for_timeout(80)
        tool(pg, '6'); pg.mouse.click(*G(x + 0.1, y + 0.1)); pg.wait_for_timeout(80)
    make_gear(-1, 3); make_gear(2.5, 3)
    gs = scene(pg, "s.bodies.filter(b => b.gear)")
    pins = scene(pg, "s.joints.filter(j => j.kind === 'hinge')")
    check('⚙️ Gear turns a ball into a gear; a pin on a gear goes to its centre',
          len(gs) == 2 and all(g['gear'] >= 6 for g in gs) and len(pins) == 2 and all(abs(j['lb']['x']) < 1e-6 and abs(j['lb']['y']) < 1e-6 for j in pins), (gs, pins))
    tool(pg, 'm'); drag(pg, [G(2.5, 3), G(1.5, 3.1), G(0.3, 3.1)])
    g1, g2 = scene(pg, "s.bodies.filter(b => b.gear)")
    d = math.hypot(g2['x'] - g1['x'], g2['y'] - g1['y'])
    axle = scene(pg, f"s.joints.find(j => j.b === '{g2['id']}')")
    check('a gear dropped near another snaps into mesh, its axle comes along', abs(d - (g1['r'] + g2['r'])) < 1e-6 and abs(axle['la']['x'] + 0.5 - g2['x']) < 1e-6, (round(d, 3), axle))
    tool(pg, '7'); pg.mouse.click(*G(-1, 3)); pg.wait_for_timeout(80)
    pg.keyboard.press(' '); pg.wait_for_timeout(1500)
    w = pg.evaluate(f"[window.__physix.physics.bodies.get('{g1['id']}').getAngularVelocity(), window.__physix.physics.bodies.get('{g2['id']}').getAngularVelocity()]")
    check('a motor on one gear turns the other the opposite way', abs(w[0] + 6) < 0.1 and abs(w[1] - 6 * g1['gear'] / g2['gear']) < 0.1, w)
    pg.keyboard.press('Escape')
    for pid, want in [('gearpair', [-3, 1.5]), ('geartrain', [-4, 2, -4, 4 / 3])]:
        pg.evaluate(f"""(() => {{ const P = window.__physix, s = P.emptyScene(), r = P.buildPart('{pid}', 0, 0);
          s.bodies.push(...r.bodies); s.joints.push(...r.joints); P.setScene(s); }})()""")
        pg.wait_for_timeout(80); pg.keyboard.press(' '); pg.wait_for_timeout(1200)
        got = pg.evaluate("(() => { const P = window.__physix; return P.state.scene.bodies.filter(b => b.gear).map(b => P.physics.bodies.get(b.id).getAngularVelocity()); })()")
        pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
        check(f'⚙️ part "{pid}": each gear turns at the right speed and direction', len(got) == len(want) and all(abs(a - b) < 0.05 for a, b in zip(got, want)), [round(v, 2) for v in got])
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene(), r = P.buildPart('gearcar', 0, 0);
      s.bodies.push(...r.bodies); s.joints.push(...r.joints);
      s.bodies.push({ id: 'hill', kind: 'line', x: 4, y: 0, angle: 0, points: [{ x: 0, y: 0 }, { x: 8, y: 3 }, { x: 14, y: 3 }], fixed: true, material: 'normal', color: '#8d6e63' });
      P.setScene(s); })()""")
    pg.wait_for_timeout(80); pg.keyboard.press(' '); pg.wait_for_timeout(5000)
    car = pg.evaluate("(() => { const P = window.__physix, c = P.state.scene.bodies.find(b => b.kind === 'box'); return P.physics.bodies.get(c.id).getPosition(); })()")
    pg.keyboard.press('Escape')
    check('🚙 gear car drives up a hill', car['x'] > 12 and car['y'] > 4, car)
    pg.click('#btn-share'); pg.wait_for_timeout(300); link = pg.input_value('#share-link'); pg.click('#share-close')
    friend.goto(link.replace(BASE + '/', BASE + '/?debug')); friend.wait_for_timeout(600)
    check('gears survive a share link', friend.evaluate(f"(()=>{{const s={SCENE};return s.bodies.filter(b=>b.gear).map(b=>b.gear).join()}})()") == '12,6')

    # ---- categories, new tools and the Properties panel
    fresh(pg)
    groups = pg.eval_on_selector_all('#toolbar .tool-group', 'bs => bs.map(b => b.dataset.group)')
    check('tools are grouped as Shapes, Structures, Mechanical, Vehicles, Forces, Materials, Game',
          groups == ['move', 'select', 'shapes', 'structures', 'mechanical', 'vehicles', 'forces', 'materials', 'game', 'parts', 'erase'], groups)
    flys = pg.evaluate("Object.fromEntries([...document.querySelectorAll('.flyout')].map(f => [f.dataset.flyout, [...f.querySelectorAll('[data-tool],[data-mat],[data-action]')].map(b => b.dataset.tool || b.dataset.mat || b.dataset.action)]))")
    check('each category has its things', flys['shapes'] == ['circle', 'box', 'peg', 'triangle', 'draw'] and flys['structures'] == ['wall', 'platform', 'pen']
          and flys['mechanical'][:4] == ['gear', 'pulley', 'lever', 'spring'] and flys['vehicles'] == ['car', 'bike', 'ragdoll', 'wheel', 'motor', 'rocket']
          and flys['forces'] == ['magnet', 'wind', 'water', 'gravity'] and flys['materials'][:5] == ['normal', 'wood', 'metal', 'rubber', 'ice'], flys)
    def T(x, y):
        return pg.evaluate(f"""(() => {{ const r = document.getElementById('canvas').getBoundingClientRect(), c = window.__physix.cam;
          return [r.left + r.width/2 + ({x} - c.x)*c.scale, r.top + r.height/2 - ({y} - c.y)*c.scale]; }})()""")
    use(pg, 'shapes', 'triangle'); pg.mouse.click(*T(-6, 6))
    use(pg, 'shapes', 'peg'); pg.mouse.click(*T(-4, 6))
    use(pg, 'structures', 'wall'); pg.mouse.click(*T(-8, 0))
    use(pg, 'structures', 'platform'); pg.mouse.click(*T(6, 3))
    use(pg, 'forces', 'magnet'); pg.mouse.click(*T(9, 6))
    kinds2 = scene(pg, "s.bodies.slice(1).map(b => [b.kind, !!b.fixed, b.material, b.kind === 'poly' ? b.points.length : 0])")
    check('triangle, fixed circle, wall, platform and magnet tools', kinds2 == [['poly', False, 'normal', 3], ['circle', True, 'normal', 0], ['box', True, 'wood', 0], ['box', True, 'wood', 0], ['box', False, 'magnet', 0]], kinds2)
    wall = scene(pg, "s.bodies.find(b => b.kind === 'box' && b.h > 2)")
    check('a wall stands on the spot you tap', abs(wall['y'] - wall['h'] / 2) < 0.05 if wall else False, wall)
    use(pg, 'mechanical', 'gear'); pg.mouse.click(*T(-2, 8)); pg.mouse.click(*T(-0.3, 8))
    gears = scene(pg, "s.bodies.filter(b => b.gear)")
    d = math.hypot(gears[1]['x'] - gears[0]['x'], gears[1]['y'] - gears[0]['y']) if len(gears) == 2 else 0
    check('Gear tool: gears come on a pin, a second one snaps into mesh', len(gears) == 2 and abs(d - gears[0]['r'] - gears[1]['r']) < 1e-6
          and scene(pg, "s.joints.filter(j => j.kind === 'hinge' && s.bodies.find(b => b.id === j.b)?.gear).length") == 2
          and pg.evaluate("window.__physix.physics.gearLinks.length") == 1, round(d, 3))
    use(pg, 'vehicles', 'wheel'); pg.mouse.click(*T(6, 3))
    check('Wheel tool puts a wheel on an axle on the shape you tap', scene(pg, "(() => { const w = s.bodies[s.bodies.length - 1]; return w.kind === 'circle' && w.material === 'rubber' && s.joints.some(j => j.b === w.id && j.kind === 'hinge' && s.bodies.find(b => b.id === j.a)?.w === 4) })()"))
    use(pg, 'vehicles', 'car'); pg.mouse.click(*T(-12, 0.2))
    check('Car tool drops a car', scene(pg, "s.joints.filter(j => j.kind === 'motor').length") == 2)
    pg.click('[data-group="forces"]'); pg.click('.flyout:not([hidden]) [data-action="gravity"]')
    g_off = scene(pg, "s.gravity"); pg.click('.flyout:not([hidden]) [data-action="gravity"]'); pg.keyboard.press('Escape')
    check('Forces › Gravity switches gravity off and on', g_off is False and scene(pg, "s.gravity") is True)
    material(pg, 'wood')
    check('Materials on the left pick what new things are made of', pg.evaluate("window.__physix.state.material") == 'wood'
          and pg.evaluate("document.querySelector('[data-group=materials] .sw-ic').style.background").replace(' ', '') in ('rgb(192,138,85)', '#c08a55'))
    material(pg, 'normal')

    # pulley: the heavy side goes down, the light side up
    fresh(pg)
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'L', kind: 'box', x: -2, y: 4, angle: 0, w: 1, h: 1, fixed: false, material: 'normal', color: '#4d96ff' },
                    { id: 'H', kind: 'box', x: 2, y: 4, angle: 0, w: 1, h: 1, fixed: false, material: 'heavy', color: '#555' });
      P.openScene(s, { name: 'pulley' }); P.cam.x = 0; P.cam.y = 5; })()""")
    use(pg, 'mechanical', 'pulley'); pg.mouse.click(*T(-2, 4)); pg.mouse.click(*T(0, 8)); pg.mouse.click(*T(2, 4))
    pj = scene(pg, "s.joints.find(j => j.kind === 'pulley')")
    check('Pulley tool: first thing, wheel, second thing', pj and pj['a'] == 'L' and pj['b'] == 'H' and abs(pj['p']['y'] - 8) < 0.1, pj)
    pg.keyboard.press(' '); pg.wait_for_timeout(1200)
    ys = pg.evaluate("['L', 'H'].map(id => window.__physix.physics.bodies.get(id).getPosition().y)")
    pg.keyboard.press('Escape')
    check('pulley: the heavy box goes down and lifts the light one', ys[0] > 5 and ys[1] < 3, [round(y, 2) for y in ys])
    pg.click('#btn-share'); pg.wait_for_timeout(300); plink = pg.input_value('#share-link'); pg.click('#share-close')
    friend.goto(plink.replace(BASE + '/', BASE + '/?debug')); friend.wait_for_timeout(600)
    check('pulleys survive a share link', friend.evaluate(f"(()=>{{const s={SCENE};const j=s.joints.find(j=>j.kind==='pulley');return !!j && Math.abs(j.p.y-8)<0.1}})()"))
    tool(pg, 'e'); pg.mouse.click(*T(0, 8))
    check('erasing the pulley wheel removes the pulley', scene(pg, "s.joints.length") == 0)

    # lever: a heavy ball on one end tips it
    fresh(pg)
    use(pg, 'mechanical', 'lever'); drag(pg, [T(-3, 1.2), T(0, 1.2), T(3, 1.2)])
    lev = scene(pg, "s.bodies.filter(b => b.group)")
    check('Lever tool: a plank on a pivot, as one machine', len(lev) == 2 and {b['groupName'] for b in lev} == {'Lever'} and scene(pg, "s.joints.filter(j => j.kind === 'hinge').length") == 1)
    pg.evaluate("""(() => { const P = window.__physix, s = JSON.parse(JSON.stringify(P.state.scene));
      s.bodies.push({ id: 'rock', kind: 'circle', x: 2.6, y: 2.5, angle: 0, r: 0.4, fixed: false, material: 'heavy', color: '#555' }); P.openScene(s, { name: 'lever' }); })()""")
    pg.keyboard.press(' '); pg.wait_for_timeout(1500)
    ang = pg.evaluate("(() => { const P = window.__physix, pl = P.state.scene.bodies.find(b => b.kind === 'box'); return P.physics.bodies.get(pl.id).getAngle(); })()")
    pg.keyboard.press('Escape')
    check('lever: a heavy rock on the right end tips it down to the right', ang < -0.15, round(ang, 2))

    # Properties panel
    fresh(pg)
    tool(pg, '2'); pg.mouse.click(*T(0, 5)); tool(pg, 'm'); pg.mouse.click(*T(0, 5)); pg.wait_for_timeout(100)
    pg.click('#inspector [data-act="props"]'); pg.wait_for_timeout(150)
    check('Properties (from the selection bar) shows the selected ball', pg.is_visible('#props') and 'Ball' in pg.inner_text('#props .props-head'))
    def setp(k, v):
        el = pg.locator(f'#props input[type=number][data-key="{k}"]'); el.fill(str(v)); el.press('Enter'); pg.wait_for_timeout(80)
    ball = lambda: pg.evaluate("(() => { const P = window.__physix, b = P.state.scene.bodies.find(b => b.kind === 'circle'); return { d: b.density, m: P.physics.bodies.get(b.id).getMass(), g: b.gravityScale, vx: b.vx, f: b.friction, e: b.restitution }; })()")
    setp('mass', 2)
    check('setting the mass sets the density (and the physics mass)', abs(ball()['m'] - 2) < 1e-6 and pg.input_value('#props input[data-key="density"]') == '2122', ball())
    setp('density', 500)
    check('density in kg/m³ (water reads 1000)', abs(ball()['d'] - 0.6) < 1e-9 and abs(float(pg.input_value('#props input[data-key="mass"]')) - 0.471) < 0.001, ball())
    setp('friction', 0.3); setp('restitution', 0.8)
    check('friction and restitution', ball()['f'] == 0.3 and ball()['e'] == 0.8)
    pg.evaluate("(() => { const P = window.__physix, b = P.state.scene.bodies.find(b => b.kind === 'circle'); return [...P.physics.bodies.get(b.id).getFixtureList ? [P.physics.bodies.get(b.id).getFixtureList()] : []].map(f => [f.getFriction(), f.getRestitution()]); })()")
    fx = pg.evaluate("(() => { const P = window.__physix, b = P.state.scene.bodies.find(b => b.kind === 'circle'), f = P.physics.bodies.get(b.id).getFixtureList(); return [f.getFriction(), f.getRestitution(), f.getDensity()]; })()")
    check('the physics uses them', fx == [0.3, 0.8, 0.6], fx)
    setp('gravityScale', 0); setp('vx', 3)
    pg.keyboard.press(' '); pg.wait_for_timeout(1500)
    pos = pg.evaluate("(() => { const P = window.__physix, b = P.state.scene.bodies.find(b => b.kind === 'circle'), q = P.physics.bodies.get(b.id).getPosition(); return [q.x, q.y]; })()")
    pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    check('gravity scale 0 floats; a start speed of 3 m/s moves it 3 m a second', abs(pos[1] - 5) < 0.05 and 4.0 < pos[0] < 5.0, [round(v, 2) for v in pos])
    pg.click('#btn-share'); pg.wait_for_timeout(300); qlink = pg.input_value('#share-link'); pg.click('#share-close')
    friend.goto(qlink.replace(BASE + '/', BASE + '/?debug')); friend.wait_for_timeout(600)
    check('properties survive a share link', friend.evaluate(f"(()=>{{const b={SCENE}.bodies.find(b=>b.kind==='circle');return Math.abs(b.density-0.6)<1e-9&&b.friction===0.3&&b.restitution===0.8&&b.gravityScale===0&&b.vx===3}})()"))
    pg.mouse.click(*T(0, 5)); pg.wait_for_timeout(80)
    pg.locator('#props select[data-key="material"]').select_option('metal'); pg.wait_for_timeout(80)
    check('a new material replaces the own density, friction and bounciness', ball()['d'] is None and ball()['f'] is None and scene(pg, "s.bodies.find(b=>b.kind==='circle').material") == 'metal')
    pg.click('#props-reset'); pg.wait_for_timeout(80)
    check('Reset goes back to the material', ball() == {'d': None, 'm': ball()['m'], 'g': None, 'vx': None, 'f': None, 'e': None})
    tool(pg, '3'); pg.mouse.click(*T(3, 5)); tool(pg, 's'); drag(pg, [T(-1.5, 3.5), T(1, 6), T(4.5, 6.5)]); pg.wait_for_timeout(80)
    pg.click('#inspector [data-act="props"]') if not pg.is_visible('#props') else None
    pg.wait_for_timeout(100)
    setp('friction', 1.2)
    check('with several things picked, a change goes to all of them', scene(pg, "s.bodies.filter(b => b.friction === 1.2).length") == 2)

    # ---- ragdoll
    fresh(pg)
    use(pg, 'vehicles', 'ragdoll'); pg.mouse.click(678, 420); pg.wait_for_timeout(100)
    rd = scene(pg, "(() => { const bs = s.bodies.filter(b => b.kind !== 'ground'); return { b: bs.length, j: s.joints.filter(j => j.kind === 'hinge' && j.limit && j.stiff && j.quiet).length, g: new Set(bs.map(b => b.groupName)).size, n: bs[0].groupName }; })()")
    check('Ragdoll tool places a person: 11 pieces, 10 bendy pins, one group', rd == {'b': 11, 'j': 10, 'g': 1, 'n': 'Ragdoll'}, rd)
    head0 = scene(pg, "s.bodies.find(b => b.kind === 'circle').y")
    pg.click('#btn-play'); pg.wait_for_timeout(2500)
    st = pg.evaluate("""(() => { const P = window.__physix; const hs = [...P.physics.jointsById.values()];
      const bad = hs.some(j => { const a = j.getJointAngle(), lo = j.getLowerLimit(), hi = j.getUpperLimit(); return a < lo - 0.15 || a > hi + 0.15; });
      const head = [...P.physics.bodies.values()].find(b => b.getFixtureList().getShape().getType() === 'circle');
      return { bad, y: head.getPosition().y, limits: hs.every(j => j.isLimitEnabled()) }; })()""")
    check('the ragdoll slumps to the ground and never bends past its limits', st['limits'] and not st['bad'] and st['y'] < head0 - 1, st)
    pg.click('#btn-stop'); pg.wait_for_timeout(100)
    clean = pg.evaluate("(() => { const s = window.__physix.sanitizeScene(structuredClone(window.__physix.state.scene)); return s.joints.filter(j => j.limit && j.stiff && j.quiet).length; })()")
    check('share links keep the ragdoll bend limits and stiffness', clean == 10, clean)
    # a plain pin can be given limits and stiffness in Properties
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'Bx', kind: 'box', x: 0, y: 4, angle: 0, w: 3, h: 0.3, fixed: false, material: 'normal', color: '#f80' });
      s.joints.push({ id: 'H', kind: 'hinge', a: null, la: { x: -1.5, y: 4 }, b: 'Bx', lb: { x: -1.5, y: 0 } });
      P.openScene(s, { name: 'pin' }); P.state.tool = 'hand'; P.state.selectedJointId = 'H'; P.showEditor(); })()""")
    if not pg.is_visible('#props'): pg.click('#inspector [data-act="props"]')
    pg.wait_for_timeout(100)
    pg.click('#props input[data-key="limited"]'); pg.wait_for_timeout(80)
    for k, v in (('lo', -30), ('hi', 45), ('stiff', 4)):
        el = pg.locator(f'#props input[type=number][data-key="{k}"]'); el.fill(str(v)); el.press('Enter'); pg.wait_for_timeout(80)
    hj = scene(pg, "s.joints[0]")
    check('a pin gets bend limits and stiffness from Properties', abs(hj['limit'][0] + math.pi / 6) < 1e-9 and abs(hj['limit'][1] - math.pi / 4) < 1e-9 and hj['stiff'] == 4, hj)
    pg.click('#btn-play'); pg.wait_for_timeout(1500)
    ang = pg.evaluate("window.__physix.physics.jointsById.get('H').getJointAngle()")
    check('the plank swings down only as far as the limit', -math.pi / 6 - 0.1 < ang < -math.pi / 6 + 0.1, ang)
    pg.click('#btn-stop')

    # ---- ⌨️ keys: drive motors and rockets while it plays
    fresh(pg)
    example(pg, 'drive')
    carx = lambda: pg.evaluate("(() => { const P = window.__physix; return P.physics.bodies.get(P.state.scene.followId).getPosition().x; })()")
    pg.click('#btn-play'); pg.wait_for_timeout(800)
    ctl = pg.evaluate("[...document.querySelectorAll('#controls .ctl')].map(b => b.textContent)")
    x0 = carx()
    check('a world with keys shows big on-screen buttons for them', ctl == ['←', '→', '↑'] and pg.is_visible('#controls'), ctl)
    check('the car waits for its key', abs(x0) < 0.3, x0)
    pg.keyboard.down('ArrowRight'); pg.wait_for_timeout(1500); pg.keyboard.up('ArrowRight'); x1 = carx()
    check('holding → drives the car forward', x1 > 4, x1)
    pg.wait_for_timeout(400)
    rk = pg.evaluate("(() => { const P = window.__physix, t = P.state.scene.thrusters[0]; return P.physics.isOn(t.id); })()")
    pg.keyboard.down('ArrowUp'); pg.wait_for_timeout(100)
    rk2 = pg.evaluate("(() => { const P = window.__physix, t = P.state.scene.thrusters[0]; return P.physics.isOn(t.id); })()")
    pg.keyboard.up('ArrowUp'); pg.wait_for_timeout(100)
    rk3 = pg.evaluate("(() => { const P = window.__physix, t = P.state.scene.thrusters[0]; return P.physics.isOn(t.id); })()")
    check('↑ fires the rocket only while it is held', (rk, rk2, rk3) == (False, True, False), (rk, rk2, rk3))
    x2 = carx(); btn = pg.locator('#controls .ctl[data-key="ArrowLeft"]').bounding_box()
    pg.mouse.move(btn['x'] + 30, btn['y'] + 30); pg.mouse.down(); pg.wait_for_timeout(1500)
    lit = pg.evaluate("document.querySelector('#controls .ctl[data-key=\"ArrowLeft\"]').classList.contains('down')")
    pg.mouse.up(); x3 = carx()
    check('holding the on-screen ← button backs the car up', lit and x3 < x2 - 0.8, (x2, x3))
    pg.click('#btn-stop'); pg.wait_for_timeout(100)
    check('the buttons go away when it stops', not pg.is_visible('#controls'))
    car = pg.evaluate("window.__physix.buildPart('car', 0, 0).joints.filter(j => j.kind === 'motor').map(j => [j.key, j.keyBack, j.keyMode])")
    check('the Car part comes with the arrow keys', car == [['ArrowRight', 'ArrowLeft', 'hold']] * 2, car)
    # the three ways a key can work a motor: hold (rolls free), hold still (brake), tap on/off
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      const mk = (id, x, mode, key) => { s.bodies.push({ id, kind: 'box', x: x + 1, y: 6, angle: 0, w: 2, h: 0.3, fixed: false, material: 'normal', color: '#f80' });
        s.joints.push({ id: 'j' + id, kind: 'motor', a: null, la: { x, y: 6 }, b: id, lb: { x: -1, y: 0 }, speed: 2, key, keyMode: mode }); };
      mk('H', -8, 'hold', 'a'); mk('B', -3, 'brake', 'b'); mk('T', 2, 'toggle', 't');
      P.openScene(s, { name: 'keys' }); })()""")
    pg.click('#btn-play'); pg.wait_for_timeout(1200)
    ang = lambda: pg.evaluate("(() => { const P = window.__physix; return ['jH', 'jB', 'jT'].map(id => P.physics.jointsById.get(id).getJointAngle()); })()")
    on = lambda: pg.evaluate("(() => { const P = window.__physix; return ['jH', 'jB', 'jT'].map(id => P.physics.jointsById.get(id).isMotorEnabled()); })()")
    a0 = ang()
    check('with no key: a "hold" arm flops down, a "hold still" arm keeps its place', a0[0] < -1 and abs(a0[1]) < 0.05, a0)
    pg.keyboard.press('t'); pg.wait_for_timeout(300); e1 = on()
    pg.keyboard.press('t'); pg.wait_for_timeout(100); e2 = on()
    check('a "tap on and off" key switches its motor on, then off', e1[2] and not e2[2], (e1, e2))
    pg.keyboard.down('b'); pg.wait_for_timeout(600); pg.keyboard.up('b'); a1 = ang(); pg.wait_for_timeout(500); a2 = ang()
    check('holding the key turns the "hold still" arm, which then stays put', a1[1] > 0.5 and abs(a2[1] - a1[1]) < 0.05, (a1[1], a2[1]))
    pg.click('#btn-stop'); pg.wait_for_timeout(100)
    # setting keys in Properties
    pg.evaluate("(() => { const P = window.__physix; P.state.tool = 'hand'; P.state.selectedId = null; P.state.selectedJointId = 'jH'; P.showEditor(); })()")
    if not pg.is_visible('#props'): pg.click('#inspector [data-act="props"]')
    pg.wait_for_timeout(100)
    pg.click('#props [data-keyfor="keyBack"]'); pg.wait_for_timeout(50); pg.keyboard.press('q'); pg.wait_for_timeout(100)
    pg.locator('#props select[data-key="keyMode"]').select_option('toggle'); pg.wait_for_timeout(80)
    pg.click('#props [data-keyfor="key"]'); pg.keyboard.press('ArrowUp'); pg.wait_for_timeout(100)
    kj = scene(pg, "s.joints.find(j => j.id === 'jH')")
    check('Properties sets a motor\'s keys and how they work', (kj.get('key'), kj.get('keyBack'), kj.get('keyMode')) == ('ArrowUp', 'q', 'toggle'), kj)
    pg.click('#props [data-keyclear="keyBack"]'); pg.wait_for_timeout(80)
    check('× clears a key', 'keyBack' not in scene(pg, "s.joints.find(j => j.id === 'jH')"))
    clean = pg.evaluate("(() => { const s = window.__physix.sanitizeScene({ ...structuredClone(window.__physix.state.scene), joints: [...structuredClone(window.__physix.state.scene.joints), { id: 'bad', kind: 'motor', a: null, la: {x:0,y:0}, b: 'H', lb: {x:0,y:0}, key: 'Shift', keyMode: 'evil' }] }); return s.joints.map(j => [j.id, j.key || null, j.keyMode || null]); })()")
    check('share links keep keys and drop odd ones', ['jT', 't', 'toggle'] in clean and ['bad', None, None] in clean, clean)
    # tapping your own button presses it (a challenge's buttons still need a thing to press them)
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'W', kind: 'circle', x: 3, y: 3, angle: 0, r: 0.6, fixed: false, material: 'normal', color: '#555' },
                    { id: 'Btn', kind: 'button', x: 0, y: 0.2, angle: 0, w: 1.2, h: 0.4, fixed: true, material: 'normal', color: '#e53935', action: 'start' });
      s.joints.push({ id: 'M', kind: 'motor', a: null, la: { x: 3, y: 3 }, b: 'W', lb: { x: 0, y: 0 }, speed: -6 });
      s.wires.push({ id: 'wr', from: 'Btn', to: 'M' });
      P.openScene(s, { name: 'btn' }); P.cam.x = 0; P.cam.y = 3; })()""")
    pg.click('#btn-play'); pg.wait_for_timeout(300)
    off0 = not pg.evaluate("window.__physix.physics.isOn('M')")
    bp = pg.evaluate("(() => { const P = window.__physix, c = document.getElementById('canvas').getBoundingClientRect(); return [c.left + c.width / 2 + (0 - P.cam.x) * P.cam.scale, c.top + c.height / 2 - (0.2 - P.cam.y) * P.cam.scale]; })()")
    pg.mouse.click(bp[0], bp[1]); pg.wait_for_timeout(200)
    check('tapping a 🔘 button while it plays presses it', off0 and pg.evaluate("window.__physix.physics.isOn('M')"), bp)
    pg.click('#btn-stop')
    lv = pg.evaluate("window.__physix.LEVELS.findIndex(l => l.id === 'buttoncar')"); level(pg, lv)
    pg.click('#btn-play'); pg.wait_for_timeout(300)
    lb = pg.evaluate("(() => { const P = window.__physix, b = P.state.scene.bodies.find(b => b.kind === 'button'), c = document.getElementById('canvas').getBoundingClientRect(); return [c.left + c.width / 2 + (b.x - P.cam.x) * P.cam.scale, c.top + c.height / 2 - (b.y - P.cam.y) * P.cam.scale]; })()")
    pg.mouse.click(lb[0], lb[1]); pg.wait_for_timeout(200)
    check('a challenge\'s button can\'t be pressed by tapping', not pg.evaluate("(() => { const P = window.__physix; return P.state.scene.joints.some(j => j.kind === 'motor' && P.physics.isOn(j.id)); })()"))
    pg.click('#btn-stop')
    # pinball: a flipper swings up while its key is held and falls back after
    example(pg, 'pinball'); pg.click('#btn-play'); pg.wait_for_timeout(500)
    fa = lambda: pg.evaluate("(() => [...window.__physix.physics.jointsById.values()].filter(j => j.getUserData().kind === 'motor').map(j => j.getJointAngle()))()")
    pg.keyboard.down('ArrowLeft'); pg.wait_for_timeout(300); up = fa(); pg.keyboard.up('ArrowLeft'); pg.wait_for_timeout(600); down = fa()
    check('pinball: ← flips the left flipper up to its stop, and it falls back', abs(up[0] - 0.9) < 0.1 and abs(up[1]) < 0.05 and abs(down[0]) < 0.1, (up, down))
    pg.click('#btn-stop')
    # the driving challenge can be won by driving
    lv = pg.evaluate("window.__physix.LEVELS.findIndex(l => l.id === 'drive')"); level(pg, lv)
    pg.click('#btn-play'); pg.keyboard.down('ArrowRight')
    try: pg.wait_for_selector('#win:not([hidden])', timeout=16000); won = True
    except Exception: won = False
    pg.keyboard.up('ArrowRight')
    check('"Drive home": hold → and the car reaches the flag', won)
    if pg.is_visible('#win'): pg.click('#win-keep')
    pg.wait_for_timeout(100)
    if pg.evaluate("window.__physix.state.mode") == 'run': pg.click('#btn-stop')

    # ---- 🏔️ hill climb: springy wheels, leaning, "Driver down!", the distance meter
    fresh(pg)
    example(pg, 'hillclimb')
    hc = pg.evaluate("""(() => { const P = window.__physix, s = P.state.scene;
      return { springy: s.joints.filter(j => j.kind === 'motor' && j.spring > 0).length, head: s.bodies.filter(b => b.head).length,
               fill: s.bodies.filter(b => b.kind === 'line' && b.fill).length, odo: !!s.odometer,
               types: [...P.physics.jointsById.values()].filter(j => j.getUserData().spring > 0).map(j => j.getType()) }; })()""")
    check('the Hill climb example: a jeep on springy wheels, a driver, filled hills, a distance meter',
          hc['springy'] == 2 and hc['head'] == 1 and hc['fill'] >= 3 and hc['odo'] and hc['types'] == ['wheel-joint'] * 2, hc)
    pg.click('#btn-play'); pg.wait_for_timeout(600)
    sus0 = pg.evaluate("(() => [...window.__physix.physics.jointsById.values()].filter(j => j.getUserData().spring > 0).map(j => j.getJointTranslation()))()")
    pg.keyboard.down('ArrowRight'); pg.wait_for_timeout(2500); pg.keyboard.up('ArrowRight')
    odo = pg.inner_text('#odometer b')
    check('the suspension is squashed by the jeep\'s weight', all(abs(t) > 0.01 for t in sus0), sus0)
    check('the distance meter counts the metres driven', pg.is_visible('#odometer') and odo.endswith(' m') and int(odo.split()[0]) > 8, odo)
    pg.click('#btn-stop'); pg.wait_for_timeout(100)
    check('the distance meter hides when it stops', not pg.is_visible('#odometer'))
    # leaning: with no gravity, → tips the jeep nose-up and ← nose-down
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene(), v = P.buildPart('car', 0, 4);
      s.gravity = false; s.bodies.push(...v.bodies); s.joints.push(...v.joints); s.followId = v.bodies.find(b => b.kind === 'poly').id;
      P.openScene(s, { name: 'lean' }); })()""")
    spin = "(() => { const P = window.__physix; return P.physics.bodies.get(P.state.scene.followId).getAngularVelocity(); })()"
    pg.click('#btn-play'); pg.wait_for_timeout(200)
    pg.keyboard.down('ArrowRight'); pg.wait_for_timeout(500); w1 = pg.evaluate(spin); pg.keyboard.up('ArrowRight')
    pg.keyboard.down('ArrowLeft'); pg.wait_for_timeout(900); w2 = pg.evaluate(spin); pg.keyboard.up('ArrowLeft')
    check('→ tips the car nose-up and ← nose-down (to balance it in the air)', w1 > 0.3 and w2 < -0.1, (w1, w2))
    pg.click('#btn-stop'); pg.wait_for_timeout(100)
    # landing on its head: Driver down, the keys stop working
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene(), v = P.buildPart('car', 0, 3);
      const cx = 0, cy = 4;  // turn the whole jeep upside down
      for (const b of v.bodies) { b.x = 2 * cx - b.x; b.y = 2 * cy - b.y; b.angle = (b.angle || 0) + Math.PI; }
      s.bodies.push(...v.bodies); s.joints.push(...v.joints); s.followId = v.bodies.find(b => b.kind === 'poly').id; s.odometer = true;
      P.openScene(s, { name: 'crash' }); })()""")
    pg.click('#btn-play'); pg.wait_for_timeout(1500)
    crashed = pg.evaluate("window.__physix.physics.crashed")
    hint = pg.inner_text('#hint')
    pg.keyboard.down('ArrowRight'); pg.wait_for_timeout(200)
    still_off = not pg.evaluate("(() => { const P = window.__physix; return P.state.scene.joints.some(j => j.kind === 'motor' && P.physics.isOn(j.id)); })()")
    pg.keyboard.up('ArrowRight')
    check('landing on the driver\'s head: "Driver down!" and the keys stop working', crashed and 'Driver down' in hint and still_off and '💥' in pg.inner_text('#odometer'), hint)
    pg.click('#btn-stop'); pg.wait_for_timeout(100)
    check('Stop puts the driver back up', not pg.evaluate("window.__physix.physics.crashed"))
    # the bike rides
    example(pg, 'dirtbike'); pg.click('#btn-play'); pg.wait_for_timeout(300)
    bx0 = carx(); pg.keyboard.down('ArrowRight'); pg.wait_for_timeout(3000); pg.keyboard.up('ArrowRight'); bx1 = carx()
    check('the dirt bike rides with → without flipping', bx1 - bx0 > 5 and not pg.evaluate("window.__physix.physics.crashed"), (bx0, bx1))
    pg.click('#btn-stop'); pg.wait_for_timeout(100)
    bk = pg.evaluate("window.__physix.buildPart('bike', 0, 0).joints.filter(j => j.spring > 0).length")
    check('the Bike part has springy wheels', bk == 2, bk)
    # Properties: suspension and tipping
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'Cb', kind: 'box', x: 0, y: 2, angle: 0, w: 3, h: 0.5, fixed: false, material: 'normal', color: '#f80' },
                    { id: 'Wh', kind: 'circle', x: 1, y: 1, angle: 0, r: 0.5, fixed: false, material: 'rubber', color: '#333' });
      s.joints.push({ id: 'Mo', kind: 'motor', a: 'Cb', la: { x: 1, y: -1 }, b: 'Wh', lb: { x: 0, y: 0 }, speed: -6, key: 'ArrowRight' });
      P.openScene(s, { name: 'sus' }); P.state.tool = 'hand'; P.state.selectedJointId = 'Mo'; P.showEditor(); })()""")
    if not pg.is_visible('#props'): pg.click('#inspector [data-act="props"]')
    pg.wait_for_timeout(100)
    pg.click('#props input[data-key="springy"]'); pg.wait_for_timeout(100)
    for k, v in (('spring', 6), ('springDamp', 0.4), ('lean', 12)):
        el = pg.locator(f'#props input[type=number][data-key="{k}"]'); el.fill(str(v)); el.press('Enter'); pg.wait_for_timeout(80)
    mj = scene(pg, "s.joints[0]")
    check('Properties makes a wheel springy and sets how much the key tips the car', (mj.get('spring'), mj.get('springDamp'), mj.get('lean')) == (6, 0.4, 12), mj)
    clean = pg.evaluate("(() => { const P = window.__physix, v = P.buildPart('car', 0, 0), s = P.emptyScene(); s.bodies.push(...v.bodies, { id: 'L', kind: 'line', x: 0, y: 0, angle: 0, points: [{x:0,y:0},{x:5,y:1}], fixed: true, material: 'normal', color: '#6abf4b', fill: true }); s.joints.push(...v.joints); s.odometer = true; s.followId = v.bodies[2].id; const c = P.sanitizeScene(s); return { spring: c.joints.filter(j => j.spring).length, lean: c.joints.filter(j => j.lean).length, quiet: c.joints.filter(j => j.quiet).length, head: c.bodies.filter(b => b.head).length, fill: c.bodies.filter(b => b.fill).length, odo: c.odometer }; })()")
    check('share links keep springs, tipping, the driver\'s head, filled hills and the meter', clean == {'spring': 2, 'lean': 1, 'quiet': 2, 'head': 1, 'fill': 1, 'odo': True}, clean)
    # the Hill climb challenge can be won by driving carefully
    lv = pg.evaluate("window.__physix.LEVELS.findIndex(l => l.id === 'hills')"); level(pg, lv)
    pg.click('#btn-play')
    st = "(() => { const P = window.__physix, b = P.physics.bodies.get(P.state.scene.followId); return [b.getAngle(), P.physics.crashed]; })()"
    held = None; won = False
    for _ in range(450):
        a, cr = pg.evaluate(st)
        want = 'ArrowLeft' if a > 0.45 else 'ArrowRight'
        if want != held:
            if held: pg.keyboard.up(held)
            pg.keyboard.down(want); held = want
        pg.wait_for_timeout(80)
        if pg.is_visible('#win'): won = True; break
        if cr: break
    if held: pg.keyboard.up(held)
    check('"Hill climb": drive carefully (ease off when the nose lifts) and reach the flag', won)
    if pg.is_visible('#win'): pg.click('#win-keep')
    pg.wait_for_timeout(100)
    if pg.evaluate("window.__physix.state.mode") == 'run': pg.click('#btn-stop')

    # ---- floating: what Properties calls 1000 kg/m³ is exactly as dense as the water
    fresh(pg)
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'W', kind: 'water', x: 0, y: 2, angle: 0, w: 14, h: 4, fixed: true, material: 'normal', color: '#4d96ff' });
      [500, 900, 1100].forEach((d, i) => s.bodies.push({ id: 'd' + d, kind: 'box', x: -4 + i * 4, y: 4.5, angle: 0, w: 1, h: 1, fixed: false, material: 'normal', color: '#f80' }));
      P.openScene(s, { name: 'float' }); P.state.tool = 'hand'; })()""")
    for d in (500, 900, 1100):
        pg.evaluate(f"(() => {{ const P = window.__physix; P.state.selectedJointId = null; P.state.selectedId = 'd{d}'; P.showEditor(); }})()")
        if not pg.is_visible('#props'): pg.click('#inspector [data-act="props"]')
        el = pg.locator('#props input[type=number][data-key="density"]'); el.fill(str(d)); el.press('Enter'); pg.wait_for_timeout(60)
    pg.click('#btn-play'); pg.wait_for_timeout(7000)
    ys = pg.evaluate("(() => { const P = window.__physix; return ['d500', 'd900', 'd1100'].map(id => P.physics.bodies.get(id).getPosition().y); })()")
    sub = [4.5 - y for y in ys]
    check('500 kg/m³ floats half under, 900 floats 90% under, 1100 sinks', abs(sub[0] - 0.5) < 0.05 and abs(sub[1] - 0.9) < 0.05 and ys[2] < 1, ys)
    pg.click('#btn-stop')

    # ---- position and size in Properties
    fresh(pg)
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'B', kind: 'box', x: 0, y: 4, angle: 0, w: 1, h: 1, fixed: false, material: 'normal', color: '#f80' },
                    { id: 'C', kind: 'circle', x: 3, y: 4, angle: 0, r: 0.5, fixed: false, material: 'normal', color: '#08f' });
      s.joints.push({ id: 'P', kind: 'hinge', a: null, la: { x: 3, y: 4 }, b: 'C', lb: { x: 0, y: 0 } });
      P.openScene(s, { name: 'pos' }); })()""")
    def bsel(bid):
        pg.evaluate(f"(() => {{ const P = window.__physix; P.state.tool = 'hand'; P.state.selectedJointId = null; P.state.selectedId = '{bid}'; P.showEditor(); }})()")
        if not pg.is_visible('#props'): pg.click('#inspector [data-act="props"]')
        pg.wait_for_timeout(100)
    def setb(k, v):
        el = pg.locator(f'#props input[type=number][data-key="{k}"]'); el.fill(str(v)); el.press('Enter'); pg.wait_for_timeout(80)
    bsel('B'); setb('x', 2); setb('y', 6); setb('angle', 30); setb('w', 3); setb('h', 0.5)
    bx = scene(pg, "s.bodies.find(b => b.id === 'B')")
    check('Properties sets X, Y, angle, width and height', bx['x'] == 2 and bx['y'] == 6 and abs(bx['angle'] - math.pi / 6) < 1e-9 and bx['w'] == 3 and bx['h'] == 0.5, bx)
    check('mass follows the new size', pg.input_value('#props input[data-key="mass"]') == '1.5')
    bsel('C'); setb('x', 5); setb('r', 1.2)
    cj = scene(pg, "[s.bodies.find(b => b.id === 'C'), s.joints[0].la]")
    check('moving a pinned ball by its X takes its pin along; radius', cj[0]['x'] == 5 and cj[0]['r'] == 1.2 and cj[1]['x'] == 5, cj)

    # ---- joint properties: springs, ropes, motors, rockets
    fresh(pg)
    pg.evaluate("""(() => { const P = window.__physix, s = P.emptyScene();
      s.bodies.push({ id: 'W', kind: 'box', x: 0, y: 4, angle: 0, w: 1, h: 1, fixed: false, material: 'normal', color: '#4d96ff' },
                    { id: 'R', kind: 'box', x: 6, y: 4, angle: 0, w: 1, h: 1, fixed: false, material: 'normal', color: '#f80' },
                    { id: 'Wh', kind: 'circle', x: -6, y: 4, angle: 0, r: 0.6, fixed: false, material: 'normal', color: '#555' });
      s.joints.push({ id: 'S', kind: 'spring', a: null, la: { x: 0, y: 8 }, b: 'W', lb: { x: 0, y: 0.5 } },
                    { id: 'Ro', kind: 'rope', a: null, la: { x: 6, y: 8 }, b: 'R', lb: { x: 0, y: 0.5 } },
                    { id: 'M', kind: 'motor', a: null, la: { x: -6, y: 4 }, b: 'Wh', lb: { x: 0, y: 0 }, speed: -6 });
      s.thrusters = [{ id: 'T', body: 'R', local: { x: 0, y: -0.5 }, dir: { x: 0, y: 1 }, power: 1 }];
      P.openScene(s, { name: 'joints' }); P.cam.x = 0; P.cam.y = 5; })()""")
    pg.wait_for_timeout(100)
    def jsel(jid):
        pg.evaluate(f"(() => {{ const P = window.__physix; P.state.tool = 'hand'; P.state.selectedId = null; P.state.selectedJointId = '{jid}'; P.showEditor(); }})()")
        if not pg.is_visible('#props'): pg.click('#inspector [data-act="props"]')
        pg.wait_for_timeout(100)
    def setj(k, v):
        el = pg.locator(f'#props input[type=number][data-key="{k}"]'); el.fill(str(v)); el.press('Enter'); pg.wait_for_timeout(80)
    jsel('S')
    check('a selected spring shows its stiffness, damping and rest length', pg.is_visible('#props') and 'Stiffness' in pg.inner_text('#props') and 'Damping' in pg.inner_text('#props'))
    setj('stiffness', 8); setj('damping', 1); setj('length', 2)
    sj = pg.evaluate("(() => { const j = window.__physix.physics.jointsById.get('S'); return [j.getFrequency(), j.getDampingRatio(), j.getLength()]; })()")
    check('spring stiffness, damping and rest length reach the physics', sj == [8, 1, 2], sj)
    jsel('Ro'); setj('length', 5)
    check('rope length', pg.evaluate("window.__physix.physics.jointsById.get('Ro').getMaxLength()") == 5)
    jsel('M'); setj('rpm', 120); setj('torque', 50)
    pg.locator('#props select[data-key="dir"]').select_option('ccw'); pg.wait_for_timeout(80)
    mj = scene(pg, "s.joints.find(j => j.id === 'M')")
    check('motor speed in rpm, direction and strength', abs(mj['speed'] - 120 / (60 / (2 * math.pi))) < 1e-6 and mj['torque'] == 50
          and pg.evaluate("window.__physix.physics.jointsById.get('M').getMaxMotorTorque()") == 50, mj)
    pg.evaluate("(() => { const P = window.__physix; P.state.tool = 'hand'; P.state.selectedJointId = 'T'; P.showEditor(); })()")
    if not pg.is_visible('#props'): pg.click('#inspector [data-act="props"]')
    pg.wait_for_timeout(100); setj('power', 2.5)
    check('rocket power', scene(pg, "s.thrusters[0].power") == 2.5)
    pg.keyboard.press(' '); pg.wait_for_timeout(2500)
    yW = pg.evaluate("window.__physix.physics.bodies.get('W').getPosition().y"); pg.keyboard.press('Escape')
    check('a stiff, well-damped spring with a 2 m rest length holds the box near 5.5 m', abs(yW - 5.5) < 0.15, round(yW, 3))
    pg.click('#btn-share'); pg.wait_for_timeout(300); jlink = pg.input_value('#share-link'); pg.click('#share-close')
    friend.goto(jlink.replace(BASE + '/', BASE + '/?debug')); friend.wait_for_timeout(600)
    check('joint settings survive a share link', friend.evaluate(f"(()=>{{const s={SCENE}, j=(id)=>s.joints.find(x=>x.id===id); return j('S').stiffness===8 && j('S').damping===1 && j('S').length===2 && j('Ro').length===5 && j('M').torque===50}})()"))

    check('no errors in the console', not errors, errors[:3])
    br.close()

failed = [n for n, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} passed' + (f' — FAILED: {failed}' if failed else ''))
sys.exit(1 if failed else 0)
