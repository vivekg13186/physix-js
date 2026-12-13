# ⚛️ Physix

A 2D physics playground in the spirit of Algodoo, for curious kids (about 10–14) and anyone who likes building machines.
Build something, press **Play**, and watch it go. Press **Stop** and your build comes back exactly as it was.

Built with [Planck.js](https://piqnt.com/planck.js/) (a JavaScript port of Box2D) and Vite.

## Run it

```bash
npm install
npm run dev
```

Then open the address Vite prints (usually http://localhost:5173).

## Two screens

**The start page** has everything you can open:
- **My projects** – every world you build is a project that **saves itself** while you build (no Save button).
  Each card shows a picture; its ⋯ menu can Rename, Duplicate, Share, Download as a file and Delete.
  **New project** starts an empty world, and **Open file** (top right) opens a downloaded `.physix.json` as a new project.
- **Challenges** – ten levels with your best stars and how many you've done.
- **Start from an example** – Hill climb, Dirt bike, Drive me, Pinball, Car, Dominoes, Pool, Lab, Swing balls. An example only becomes a project once you change it.
- **Learn** – short guides that open a world to practise in and walk you through it step by step (Back / Next):
  the basics (the tour), building a linkage, gears, buttons and wires, driving with the keys, making your own challenge,
  floating and sinking.

The first time, the start page offers the two-minute **tour**. Old "My worlds" saves are turned into projects automatically.

**The editor** is laid out so the world gets the room:
- **Top bar:** 🏠 back to the start page, the project's name (click to rename), Undo / Redo, **Play** / **Stop**,
  **View** (switches), **Share**, and the side-panel button. The browser's Back button also goes to the start page.
- **Left bar:** tools in categories. A category opens a small panel listing its tools with what they do and their key;
  its button shows the tool in use.

  | Category | What's in it |
  |---|---|
  | Shapes | Ball, Box, Circle (a round peg that stays put), Triangle, Draw |
  | Structures | Wall, Platform (both stay put, made of wood), Ramp |
  | Mechanical | Gear, Pulley, Lever, Spring, Pin, Rope, Rod, Glue, Pen |
  | Vehicles | Car, Bike, Ragdoll, Wheel, Motor, Rocket |
  | Forces | Magnet, Wind, Water, and a Gravity switch for the whole world |
  | Materials | Normal, Wood, Metal, Rubber, Ice, Bouncy, Heavy, Light, Sticky, Glass, Magnet |
  | Game | Goal, Star, Button, Wire |

  plus Move, Select, Parts (ready-made machines) and Erase.
- **Side panel (right):** **Properties** (of the selected thing – see below) and the **Inspector**. It sits beside the world on wide screens,
  floats over it on tablets and slides up from the bottom on phones.
- **View menu:** slow motion, motion trails, show forces, gravity, snap to grid, sound, the panels, and the tour.
- A bar of actions appears at the top of the world for whatever is selected (Stuck, Follow, Hero, Graph, Gear, Pen, Turn, Copy, Delete…).

## How to play

| Tool | What it does |
|---|---|
| ⬚ Select | Drag a box around things to pick them all; tap a thing to add it or take it out; tap empty space to let go. Drag any picked thing to move them all |
| 🧩 Parts | Ready-made machines: 🚗 car, 🌾 windmill, 🚀 rocket ship, 🏹 catapult, 🎢 seesaw, ⛵ sail boat, 🌉 rope bridge, 🕰️ pendulum, 🏗️ magnet crane, 🁢 dominoes, 🧱 box tower, 🦾 four-bar linkage, 🔧 piston, 🦀 Strandbeest walker, ⚙️ gears, 🏭 gear train, 🚙 gear car. Pick one, then tap (or drag to aim) where it goes |
| ✋ Move | Drag shapes around; tap one to pin, turn, recolour or delete it. Tap a pin, motor, spring or rope to flip or delete it. While playing: grab and throw things. Drag empty space to look around. |
| ⚽ Ball / 📦 Box | Tap to drop one, or drag to choose the size |
| 🖍️ Draw | Draw any shape with your finger; it falls and rolls like a real object |
| 🛝 Ramp | Draw a fixed line: ramps, slides, bowls |
| ✏️ Pen | Tap a shape to put a pen on it. While playing, that spot draws its path (great for linkages: try it on a coupler or a foot). Tap the pen again to take it off |
| 🦴 Rod | Drag from one point to another to make a bar with a pin hole at each end. An end that lands on a shape is pinned to it; an end that lands near another rod's hole (or a pin) snaps onto it and is pinned there. Rods slide past other rods, and through everything in their own linkage |
| 📍 Pin | Pin a shape to the background, or two shapes together (it can still spin) |
| ⚙️ Motor | A pin that spins by itself. Tap a wheel on a car. Tap the motor again to flip direction |
| 🧴 Glue | Tap one shape, then the other: they become one solid piece (a purple glue stick shows the link). Tapping where two shapes overlap glues them straight away |
| 🌀 Spring / 🪢 Rope | Drag from one thing to another (or to the background) |
| 🚀 Rocket | Drag on a shape in the direction it should fly (a tap points it up). Tap it with ✋ to flip or delete |
| 🌬️ Wind | Drag to make a windy area; tap it with ✋ to pick ⬅ ⬆ ⬇ ➡. Wind pushes things until they move along with it, so light, big things fly and heavy things hardly notice |
| 💧 Water | Drag to make a pool. Light and Slippy things float, Heavy things sink, boats turn upright |
| 🔘 Button / 🔌 Wire | "When → then" logic. Place a button, then wire it to motors or rockets (tap the button, then the motor/rocket). When something touches the button it ▶ starts them (they wait until then), ⏸ stops them or 🔄 flips their direction; tap the button with ✋ to choose |
| 🎯 Goal / ⭐ Star | Make your own challenges: bring the 👑 hero (or anything, if there's no hero) into the goal; stars are bonus |
| 🧽 Erase | Tap or swipe to delete. A swipe that starts on a joint only erases joints, so the shapes under it stay |

**Materials** (left bar): pick one before drawing, or select shapes and pick one to change them.

**Properties** (side panel, or *Properties* in the bar above a selected thing) – exact physics for each object:

| Property | Example | What it does |
|---|---|---|
| X / Y | 2 m, 6 m | where it is (several picked: moves them all together) |
| Angle | 30° | how far it is turned |
| Width / Height, Radius, Teeth | 3 m × 0.5 m | its size (a gear's size comes from its teeth) |
| Mass | 2 kg | how heavy it is; typing a mass sets the density |
| Density | 500 kg/m³ | water is 1000: below floats, above sinks |
| Friction | 0.3 | 0 slides like ice, 1 grips |
| Bounciness (restitution) | 0.8 | 0 lands with a thud, 1 bounces back as high |
| Gravity scale | 1.0 | 1 normal, 0 floats in the air, below 0 falls up |
| Start speed → / ↑ | 0 m/s | how fast it is already moving when you press Play |

Values you haven't changed come from the material (shown next to them); a dot marks your own values and
*Reset* goes back to the material. Picking a new material replaces your own density, friction and bounciness.
With several things picked (Select), a change goes to all of them. Physix is flat, so mass is density × area as if
every shape were 1.2 mm thick.

Select a **joint** (✋ tap it) to tune it in Properties:

| Joint | Settings |
|---|---|
| Spring | stiffness (bounces per second), damping (0 keeps bouncing, 1 stops at once), rest length |
| Rope | length |
| Motor | speed (rpm), direction, strength |
| Rocket | power |
| Pin | bend limits (back to / forward to, in degrees), stiffness |
| Pin, glue, spring, rope | Breakable |

**New tools:** *Gear* taps a gear onto a pin (next to another gear it snaps into mesh; drag for a bigger one).
*Pulley*: tap the first thing, then where the wheel hangs, then the second thing – the heavier side goes down.
*Lever*: drag to draw a plank; it tips on a pivot under its middle. *Wheel*: tap on a shape to put a wheel there on an axle.
*Ragdoll* (key U, also in Parts): a floppy person whose knees, elbows, hips, shoulders, neck and back bend only the way
a body does. Drop it, fling it with ✋, or sit it on a car and crash.
*Car* drops a hill-climb jeep and *Bike* a dirt bike, both driven with ← → (see *Hill climb* below); *Magnet* places a magnet block; *Wall* and *Platform* stay put.

| Stuff | |
|---|---|
| 🧱 Normal · 🏀 Bouncy · 🧊 Slippy · 🪨 Heavy · 🎈 Light | the basics |
| 🛞 Rubber | grippy and bouncy |
| 🍯 Sticky | glues itself to whatever it touches while playing (Stop un-sticks it) |
| 🪟 Glass | shatters into pieces when it hits something hard (a glass 👑 hero that breaks can't win) |
| 🔩 Metal | heavy, goes *clang*, and magnets pull it |
| 🧲 Magnet | pulls metal and other magnets (pinned magnets make great cranes) |

Every material has its own sound when it hits something: knock, boing, clang, tink, squish, and a crash when glass breaks.
The 🧪 **Lab** example shows them all, plus an upward wind.

**Controls while it plays:**
- **Grab and throw:** press on anything that moves, drag it and let go – it flies off with the speed of your swipe.
  Drag on empty space to look around; pinch or scroll to zoom. **Space** plays / pauses, **Esc** stops.
- **Tap your own 🔘 buttons** to press them (a challenge's buttons still have to be pressed by things).
- **Keys for motors and rockets:** select a motor or rocket, press *Properties*, and under **Keys** press *Set key*, then
  the key you want (arrow keys, letters or numbers). A *Back key* turns the motor (or pushes the rocket) the other way.
  *How* picks what the key does:

  | How | What happens |
  |---|---|
  | Hold – rolls free | runs while the key is held; when you let go it turns freely (cars) |
  | Hold – stays put | runs while the key is held; when you let go it holds still (arms, cranes) |
  | Tap: on / off | each press switches it on or off; the back key flips it |

  A key can work several motors at once (→ drives both wheels of a car). Each keyed motor or rocket shows its keys on a
  little label, lit while the key is held.
- **On-screen buttons:** while it plays, every key the world uses also appears as a big button at the bottom of the
  screen (← → on the left, the rest on the right), so it works on tablets and phones without a keyboard.
- Motors can have bend limits like pins: the 🎰 **Pinball** example's flippers swing up while ← / → are held and fall back
  to their stop when you let go. The 🕹️ **Drive me** example is a car with ← → and an ↑ jump rocket, and the
  **Drive home** challenge is won by driving. Keys are kept in share links, so a friend can drive your machine too.

**🏔️ Hill climb** (like Hill Climb Racing):
- The **Car** (a jeep) and **Bike** (a dirt bike) have **springy wheels** and a driver. Hold **→** to go and **←** to back
  up. The keys also **tip** the vehicle: → lifts the nose and ← pushes it down, so you can balance it in the air and land on
  your wheels. If the driver's head touches the ground it's **💥 Driver down!**: the keys stop working until you press Stop.
- The **Hill climb** and **Dirt bike** examples are 700 m of rolling hills that climb higher and get bigger the further you
  go, with ⭐ along the way and a **distance meter** at the top (with your best this time). The **Hill climb** challenge is a
  shorter, gentler track to the 🎯 flag.
- Any pin or motor can be made springy: select it, press *Properties*, and tick **Suspension → Springy** (stiffness and
  damping like a spring). A keyed motor's **Tip when driving** sets how strongly its keys tip the shape it is on.

**Machines move as one:** a placed part is one piece. ✋ drags the whole car, ⟲ ⟳ turn it, 🗑 and 🧽 delete all of it, and
📋 **Copy** makes another one next to it (works on any shape too). ✂️ **Take apart** splits it into loose pieces to tinker with.

**Several things at once (⬚ Select):** turn them, 📋 copy them (pins, glue, ropes, rockets and wires come along), 🗑 delete them,
or tap a Stuff button to change what they're all made of. **🔗 Make one machine** joins them so ✋ Move drags them together.

**Lining things up:**
- **📐 Snap to grid** (View menu): new balls, boxes, areas, stars, buttons and parts, and anything you move, land on a ½ m grid
  (finer grid lines show where). Hold **Alt** to place freely for a moment. The setting is remembered.
- **📏 Line up** (with things picked by ⬚ Select): ⇤ Left, ⇹ Centre, ⇥ Right, ⤒ Top, ⇕ Middle, ⤓ Bottom, and
  ↔ / ↕ **Spread** to make the gaps between three or more things equal. A machine counts as one thing, and its
  pins and ropes come along.
- **Arrow keys** nudge the picked (or selected) things: 0.1 m, **Shift** = 1 m, with 📐 Snap on = one grid step.

**⭐ Save as a part:** pick your machine with ⬚ Select, press ⭐ Save as part, give it a name and an icon. It appears under
**⭐ My parts** at the top of 🧩 Parts (with a picture), ready to drop into any world. ✕ on its card deletes it. Up to 30 of
your own parts are kept in this browser.

**Snap!** Tap a pin, glue, spring or rope with ✋ and press 💥 Breakable: it snaps if pulled too hard. Great for bridges.

**👑 Hero:** select a shape and press 👑 to make it the one that has to reach the goal.

**🏆 Challenges:** eight levels: Over the wall, Build a bridge, To the sky, Cross the pond, Seesaw launch, Push the button,
Space trip (no gravity) and Topple the tower. Some challenges switch off a tool (shown 🚫) so you have to find another way.
Your best stars are saved.

**First time?** The start page offers a short tour (ball → play → stop → ramp → play). View › *Take the tour again* restarts it.

**Learning extras:** select a shape and press 📈 Graph to see its speed and height while playing. 🏹 Forces shows arrows for
gravity (red), water (blue), rockets (orange) and speed (green); force arrows are compared with the object's own weight,
so the red arrow is always the same length.

**Extras:** 🎥 Follow (on a selected shape) makes the camera chase it while playing, and Stop glides the camera back.
Drag the blue dot on a selected ball or box to resize it. ✨ Trails shows where things moved. 🔊 turns sound on/off:
things go *thump* when they hit, bouncy stuff goes *boing*, and motors hum. Free-rolling balls get googly eyes.
On a tablet, use two fingers to zoom and move around.

**🌳 Inspector** (side panel, View menu, or `I`): a panel listing everything in your world as a tree: each machine, its shapes, and
the pins, motors, glue, springs, ropes, rockets and wires on them. Tap a row to select it (and the other way round),
🔎 search by name or stuff, 🎯 Show jumps the camera there. The details below let you type exact X, Y, angle, size, stuff,
motor speed and more. While playing they turn live: speed, spin, how hard each joint is pulling (with a bar towards
its breaking point), how far a motor has turned, and whether a button is pressed.
The **🩺 Checks** tab (red number = problems) spots common mistakes: a joint between two stuck things, a pin in empty air,
a spring too short to do anything, a rocket on a stuck shape, shapes overlapping before Play, double joints, things far
away, a hero with no goal, and, while playing, joints that broke and shapes that are gone. Tap a check to jump to it.

**🦴 Linkages** (machines made of bars and pins):
1. Make a base: a 📦 box, then 📌 Stuck.
2. 🦴 Rod: drag from a spot on the base upwards (the *crank*; its bottom end is pinned to the base).
3. 🦴 Rod: start on the crank's top hole (it snaps on) and drag across (the *coupler*).
4. 🦴 Rod: start on the coupler's end hole and drag down onto the base (the *rocker*).
5. ⚙️ Motor: tap the crank's bottom pin – the pin becomes a motor. ▶ Play: the crank turns, the rocker swings.

If the crank is the shortest bar and the shortest + longest bars are together no longer than the other two,
the crank goes all the way round (Grashof's rule). Otherwise the linkage rocks back and forth or gets stuck.
**⚙️ Gears:** select a ball and press ⚙️ Gear: it gets teeth (bigger balls get more teeth). Pin it with 📍 (the pin
jumps to its middle), make a second gear and drag it next to the first: it snaps into place so the teeth mesh.
Put a ⚙️ Motor on one and press Play: the other turns the opposite way. A gear with twice the teeth turns half as
fast but twice as strong; that's why the 🚙 gear car (small gear driving a big gear on its back wheel) climbs hills.
The 🌳 Inspector shows each gear's teeth and how fast it turns; Checks warns about a gear with no pin.

**Moving things you already attached** (with ✋ Move):
- 📍 Pin / ⚙️ Motor: tap the pin to pick it (a drag that starts on a pin moves the shape under it), then drag it to a new spot. Dropped on the same two things it stays on them; dropped somewhere
  else it pins whatever is there (a motor keeps its speed, 💥 and wires).
- 🪢 Rope / 🌀 Spring / 🧴 Glue: tap to pick it, then drag either end onto another shape (ropes and springs can also hang from empty space).
- 🦴 Rod: tap it, then drag one of the blue dots at its ends to stretch or turn it. The other end stays where it is,
  and the pin at the moved end goes along and holds on to whatever you drop it on.
- Everything can be undone with ↶.

**✏️ Pen:** pick the ✏️ Pen tool (`K`) and tap a shape where the pen should go (or select a shape and press ✏️ Pen in its bar). While playing, that spot draws its path (cleared on Stop).
On a coupler you get a *coupler curve*; on the Strandbeest's foot you see its flat step and lift.

**Keys:** `M` Move · `S` Select · `B` Box · `A` Triangle · `D` Draw · `F` Platform · `C` Gear · `O` Pulley · `J` Lever · `H` Wheel · `Z` Magnet · `L` Rod · `K` Pen · `P` Parts · `T` Star · `N` Button · `X` Wire · `E` Erase · `R` Rocket · `W` Water · `G` Goal · `V` Wind · `I` 🌳 Inspector · the old number keys still work (`1` Move, `2` Ball, `3` Box, `4` Draw, `5` Ramp … `0` Rope) · arrow keys nudge (Shift = more) · hold `Alt` to place without snapping · `Space` play/pause · `Esc` stop · `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo · `Delete` removes the selected shape · mouse wheel zooms · right-drag pans.

**🔗 Share:** turns the whole world into a link and a QR code. A friend opens the link (or scans the code) and gets
your world or challenge exactly as you built it. No server or account needed: the world is packed inside the link.
It opens straight in the editor and becomes one of their projects as soon as they change it.

**📲 Install:** Physix can be installed as an app (from the browser menu, or the 📲 button when the browser offers it)
and then works without internet. The start page shows an *Install app* button when the browser allows it.

## Code layout

```
src/main.js        Entry point: wires everything up, shows the start page, starts the loop
src/app.js         Shared state + core actions: undo/redo, autosave, play/stop, hint bubble, limits, tool groups
src/home.js        Start page: projects, challenges, examples, guides; going between start page and editor
src/projects.js    My projects: autosaving projects in the browser (+ turning old saves into projects)
src/guides.js      Learn guides (step-by-step, Back / Next)
src/ui.js          Editor controls: tool groups + flyouts, top bar, View menu, side panel, selection actions, keys
src/icons.js       Line icons (Lucide, ISC licence, plus a few drawn for Physix)
src/thumbs.js      Small pictures of worlds and parts
src/input.js       Mouse and touch: every tool on the canvas, pinch-zoom, erasing
src/loop.js        Frame loop: fixed 60 Hz physics, smooth drawing in between, camera, trails, sounds
src/challenges.js  Stars, goals, winning, best scores
src/tutorial.js    The tour (waits for each step) + pointing at buttons inside tool groups
src/learn.js       Speed/height graph and the Forces view
src/tree.js        🌳 Inspector: tree of shapes and constraints, details, live values, Checks
src/hillclimb.js   Hill climb: the jeep and the dirt bike, the hills, the Hill climb and Dirt bike examples
src/props.js       Properties panel: position, angle, size, mass, density, friction, bounciness, gravity scale, start speed, joint settings
src/worlds.js      Share links + QR codes, opening shared links, installing as an app
src/scene.js       Scene model (plain JSON), materials, example worlds
src/levels.js      Challenge levels
src/parts.js       Ready-made parts (🧩, incl. linkages and Jansen's Strandbeest leg geometry) + copying pieces with their joints, rockets and wires
src/physics.js     The only file that talks to Planck: builds the world, rockets, water, breaking, hit-tests
src/render.js      Canvas drawing + camera
src/geometry.js    Freehand shape simplify + triangulate (no extra libraries)
src/share.js       Share links (compressed world in the #hash), QR codes, safe loading of shared worlds
src/gallery.js     (old "My worlds" storage – no longer used; safe to delete)
src/sound.js       Synthesized sound effects (Web Audio, no sound files)
src/vendor/        qrcode-generator (MIT, Kazuhiko Arase)
public/            App icons, manifest and service worker (offline support)
tests/regress.py   End-to-end test suite (213 checks)
tests/devices.py   Layout check on iPad and iPhone sizes (no overflow, touch targets ≥ 44 px, touch works)
```

The scene JSON is the source of truth. The physics world is rebuilt from it on every edit and on Stop,
which keeps Play/Stop, undo, sharing and save/load simple.

**Limits:** up to 300 shapes, 300 connections and 40 rockets per world (keeps tablets smooth; kids get a friendly
message). Things that fall off the edge of the world are removed while playing and come back on Stop.

## Testing

`tests/regress.py` drives the real app in a browser and checks every feature: the start page, projects (autosave,
rename, duplicate, delete, reopen, files), the Back button, guides and the tour, all tools, undo/redo, Play/Stop,
the inspector, water, breaking joints, buttons and wires, all eight challenges (not winnable by doing nothing, winnable
with the intended trick), blocked tools, the tutorial, graph and forces, every material and wind, all parts and group moves/copies, selecting several things and saving your own parts, snapping, lining up and arrow keys, shortcut keys, the Inspector and its checks, rods and linkages (hand-built and ready-made), pens, moving pins, rope ends and rod ends, gears (hand-made and ready-made, speeds and directions), hill climb (springy wheels, leaning, Driver down, the distance meter, the bike, the challenge), key controls (hold, stays put, on/off, rockets, on-screen buttons, tapping buttons, the pinball and the driving challenge), the categories and every new tool (ragdoll, pulley, lever, wheel, gear, wall, platform, triangle, circle, magnet, car), the Properties panel (position, angle, size, joint settings, mass, density, friction, bounciness, gravity scale, start speed), share links, pinch-zoom, smooth camera,
limits, and every button.

```bash
pip install playwright && playwright install chromium
npm run dev                                       # in one terminal
python3 tests/regress.py http://localhost:5173    # in another (add --quick to skip the slow waits)
```

It opens the app with `?debug`, which exposes the internals to the test (nothing changes for normal visitors).

## Put it online with Vercel

`vercel.json` is already set up (Vite build, output in `dist/`, correct caching for the offline service worker).

**Option A – with GitHub (updates go live on every push):**

```bash
git init
git add .
git commit -m "Physix"
# create an empty repo on github.com, then:
git remote add origin https://github.com/<you>/physix-js.git
git push -u origin main
```

**Link previews.** `public/og.png` is the picture shown when someone posts a Physix link (WhatsApp, Slack, Discord, X,
Facebook). `vite.config.js` writes the site's full address into the preview tags at build time: on Vercel it uses your
production domain by itself; to set it yourself (for example after adding your own domain) add an environment variable
`SITE_URL=https://your-domain` in the Vercel project settings.

**Visitor counts (Vercel Web Analytics).** `src/main.js` loads Vercel Web Analytics (the `@vercel/analytics` package):
it counts page views and visitors without cookies. To start seeing numbers, open the project on vercel.com, go to
**Analytics** and press **Enable**, then deploy again. It stays off on `localhost` and with `?debug` (tests), and the
`#…` part of a link (where shared worlds live) is left out of what is counted. The offline cache (`public/sw.js`) never
keeps Vercel's `/_vercel/…` files. After pulling this change, run `npm install` once.

Then on vercel.com: **Add New → Project → import the repo → Deploy**. Vercel detects Vite by itself.

**Option B – straight from your computer:**

```bash
npx vercel          # first time: log in and answer the questions (defaults are fine)
npx vercel --prod   # publish to your real address
```

Note: share links contain the address they were made on, so links made on `localhost` only work on your own computer.
Make links from the Vercel address to send them to friends.

## Ideas for next steps

- A level editor mode: save your own challenge with a title and share it
- Timers and more sensors for the logic (e.g. "after 3 seconds", "when the goal is reached")
- More materials (sticky, glass that shatters) and sounds per material
