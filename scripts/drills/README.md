# Drill animations: the authoring toolkit

Every drill in «Тренировка» has a short looping animation of a pictogram
athlete seen from the side. `docs/drills.md` is the contract (the format
`playerz-figure/1`, the rig, the drawing, the validation); this directory is how
an animation gets written, looked at and built.

| File                             | What it is                                                        |
| -------------------------------- | ----------------------------------------------------------------- |
| `anim/<sport>/<id>.ts`           | one drill's animation, a short script that `export default`s it   |
| `texts/<sport>.json`             | the content team's texts and animation briefs (read, never write) |
| `kit.ts`                         | the authoring API: timelines for figures and balls, cues, reports |
| `ik.ts`                          | two-bone IK, feet on the ground, hands on a point, ball contacts  |
| `poses.ts`                       | canonical side-view poses (football and tennis)                   |
| `sheet.ts`                       | contact sheets and single frames as PNG, plus the problem reports |
| `build.ts`, `content.ts`         | texts + animations → `src/content/drills/` and the iOS fixtures   |
| `fixtures/<SPORT>.samples.json`  | golden samples the iPhone app checks its port against (generated) |
| `fixtures/contract.samples.json` | the same for one animation that exercises every rule (generated)  |
| `out/`                           | the PNGs `sheet.ts` writes (not committed)                        |

The runtime the app and the web use is `src/lib/drills/motion.ts` (types,
sampler, validator) and `src/lib/drills/svg.ts` (one frame as SVG).

## Before you start

Read the drill in `texts/<sport>.json`: its `steps` (the cues step through
them), and its `animation` brief (`camera`, `moments`, `mustShow`). The brief
is a plan, not a contract: where its timings fight physics, physics wins, and
say so in the script's header. Then frame it (below: at most 9 m wide with
one figure, 12 m with two) and work out the timeline from real speeds before
any pose: how far the ball goes and how fast, so how long each phase takes.
The two samples (`anim/football/fb-wall-pass.ts`,
`anim/tennis/tn-wall-forehand.ts`) show the whole method.

## The loop of work

```sh
npx tsx scripts/drills/sheet.ts fb-wall-pass                # 12 frames over the loop, and the reports
npx tsx scripts/drills/sheet.ts fb-wall-pass --speeds       # also how fast pelvis, hand, feet and ball move
npx tsx scripts/drills/sheet.ts fb-wall-pass --frames 24 --size card            # as the app's card shows it
npx tsx scripts/drills/sheet.ts fb-wall-pass --from 0.8 --to 1.3 --frames 12   # one phase, closely
npx tsx scripts/drills/sheet.ts fb-wall-pass --at 1.0 --view=-0.2,2.2          # one frame at 3x, zoomed
npx tsx scripts/drills/sheet.ts tn-wall-forehand --at 2.4 --view=-1,1.6,1   # zoomed on y 1 m and up
npx tsx scripts/drills/sheet.ts fb-wall-pass --poster       # the poster frame, at card size (--scale 2 to enlarge)
npx tsx scripts/drills/sheet.ts --poses                     # the whole pose library
npx tsx scripts/drills/sheet.ts --poses far                 # the right-handed partner's racket poses
npx tsx scripts/drills/sheet.ts --poses forehand            # the poses whose name contains "forehand", larger
npx tsx scripts/drills/build.ts --partial                   # the drills that have both a text and an animation
```

Then READ the PNG in `scripts/drills/out/` and look hard (the quality bar
below). `--view` takes `xMin,xMax` and, optionally, `yMin`: the window then
starts that far up instead of the stage's own framing (a serve's contact, a
header). A negative number needs the `=` form (`--view=-0.2,2.2`), or the
shell hands it over as an option.

`sheet.ts` prints, before drawing:

- the validator's problems (the build refuses a drill that has any);
- the poster's time (and a reminder when the drill sets none);
- `!` a view too wide for the card (more than 9 m with one figure, 12 m with
  two);
- the ball report: every segment's velocities, `e` at a bounce, the speed kept
  at a wall;
- `!` planted feet that slide (`near foot slides 2.1 cm on its toe, 0.66–0.87 s`;
  a toe "sliding" while the leg swings is a toe scraping the grass);
- `!` joints a body cannot make, with when:
  `near knee reaches -30°, outside -3…160, 0.70–2.30 s`;
- `?` arms worth a look: an elbow the picture shows bent back or folded flat.
  Arms move in three dimensions, so a serve's trophy position really does look
  like a bent-back elbow from the side; a forehand, a run or a throw never does;
- with `--speeds`, one strip per moving part (a bar every 0.05 s, the tallest
  bar the top speed written after it): how the motion is TIMED.

Fix every `!`, judge every `?`, and read the speed strips (below).

## Writing a drill

```ts
import type { Point } from '../../../../src/lib/drills/motion';
import { drill } from '../../kit';
import { passContact, passFollow, passPlant, ready } from '../../poses';

// The view is 6.5 m: the real 4.5 m to the wall fits, nothing compressed.
const d = drill({ duration: 4, view: [-0.5, 6], surface: 'grass' });
d.prop({ kind: 'wall', x: 5.5 });

const BALL: Point = [1, 0.11];
// Set: the standing (far) foot beside the ball, the passing (near) foot behind.
const set = ready(0.74, { near: 0.6, far: 0.94 });

const p = d.player();
p.at(0, set)
  .move(0.45, passPlant(0.76, { far: 0.94 }), { keys: 3, lift: 0.05 }) // the leg cocks back
  .move(0.7, passContact(0.8, { ball: BALL, far: 0.94 }), { keys: 3, ease: 'in' }) // fastest AT the ball
  .move(0.95, passFollow(0.86, { far: 0.94 }), { keys: 3, ease: 'out' }) // and slowing after it
  .move(1.6, set, { keys: 4, lift: 0.04 }) // the foot back down: one foot moves per move
  .loop(); // then still until the ball is back

const b = d.ball('football');
b.at(0, BALL).hold(0.7).roll(1.5, 5.39, { slowTo: 0.9 }).roll(3.6, BALL[0], { slowTo: 0 }).hold(4);

d.cue(0, 0).cue(0.3, 1);
d.poster(0.7); // the still: the foot on the ball
export default d.build();
```

This example passes every check: valid, no slide, no joint problem.

### The kit (`kit.ts`)

- `drill({ duration, view, surface, slow? })`. `slow` is slow motion: loop
  seconds per real second. Flights then fall with g / slow², so a slowed ball
  still flies a true parabola. Most drills read best at 1.2–2×.
- `d.prop(prop)`, `d.player({ racket?, racketHand? })`,
  `d.partner({ racket?, racketHand? })` (the right-handed partner facing left:
  `{ racket: true, racketHand: 'far' }`), `d.ball(kind)`, `d.cue(t, step)`,
  `d.poster(t)` (the still, in `[0, duration)`), `d.build()` (does not
  validate: the sheet and the build do).
- The kit's `Pose` (`import { type Pose } from '../../kit'`) is the format's
  pose plus `racketHand` and `racketFront`: a racket figure refuses a pose
  whose hand is not its own (build partner poses with `racketHand: 'far'`),
  and a pose's `racketFront` becomes its key's layer (left out when it is the
  hand's default).
- A figure: `at(t, pose, ease?)` a key (the first at 0, each after the last,
  none after the duration; times count as written, to 0.0001 s, and a pose
  field that is not a number throws at once); `after(dt, …)`; `hold(t)` the
  last pose again, on the same layer; `move(t, pose, options)` the workhorse
  (below); `loop()` or `loop(options)` closes the loop on the first pose,
  each angle the turn of it nearest where the last key left it; `poseAt(t)`
  what the app will draw (with a racket: in the figure's hand and on the
  layer drawn at `t`, so `sweetSpot(p.poseAt(t))` works).
- A key's `ease` is the easing of the segment that STARTS at it: `in`
  accelerates from rest into the next key (a strike), `out` decelerates to
  rest into it (a follow-through, a landing), `inOut` leaves and arrives at
  rest (a weight shift, a reset).
- `move(t, pose, { keys, lift, clear, ease, layerAt })` adds `keys`
  in-between keys (default 2) that keep the feet honest. Angles alone let a
  planted foot drift and a swinging toe scrape, so `move` pins a foot that is
  on the ground at the same spot in both poses (by its ankle when flat, its
  toe or its heel when that is what touches, so a heel can rise), swings a
  foot that leaves or lands on an arc `lift` high (default 0.07), lifts a foot
  that is in the air at both ends wherever it would pass closer than `clear`
  to the ground (default 0.02; a swinging leg is longest under the hip), and
  keeps a foot in the air inside what an ankle bends. Use it for every phase
  in which a foot is on the ground or swings near it.
- `move`'s `ease` (default `inOut`) is the body's easing over the whole move:
  the in-between keys sit on that curve, the segments between them are
  linear, the first leaves from rest for `in`/`inOut` and the last arrives at
  rest for `out`/`inOut`. So an `inOut` move STOPS at its pose. Through a
  passing pose use `linear`, or `in` into a strike and `out` after it; `keys: 0`
  is one segment with that easing. More keys keep pinned feet closer to still
  and an `out` lift-off from scraping (its first key is far along).
- `move`'s `layerAt` (default 1): with a racket whose layer changes in the
  move, where (0 to 1 of the move's time) the racket takes the layer of the
  pose it moves to, at the first key from there on: the starting key at 0,
  the in-betweens at k/(keys + 1), the arrival at 1. Before it, the
  in-betweens keep the starting key's layer.
- A turn (facing 1 to −1) is one segment: `move(t, pose, { keys: 0 })` or
  `at`, since every key faces 1 or −1. The figure squeezes flat as it turns.
- Move one foot per move. If both feet must change place, put a pose between
  (one foot down, the other stepping), or the figure hops.
- A ball is written as segments, each saying where the ball is at its END:
  `at(t, p)` a straight line (the first call places it at 0); `fly(t, p)` a
  flight, its arc by default g·T²/8 for its time T (a true parabola whatever
  the endpoints); `bounce(t, x)` a flight that lands; `roll(t, x, { slowTo })`
  along the ground at a constant deceleration to that fraction of its speed
  (0 stops it, 1 or absent is steady); `hold(t)`; `hide(t, p)` vanishes and
  reappears at `p`; `loop(how)`; `ground(x)` is `[x, radius]`; `positionAt(t)`
  where the app will draw it.
- `mix(a, b, s)` an in-between pose (the racket's hand and layer are `a`'s).
  The reports the sheet prints are `ballReport(anim)`, `footSkate(anim)`,
  `jointReport(anim)`, `speedReport(anim)` and `framingWarning(anim)`.

### The IK (`ik.ts`)

Every function returns a new pose and leaves its argument alone. Points are
world metres; IK needs facing 1 or −1. Each solved angle is the turn nearest
the angle the pose had, so build a key from a pose that is already close to it.
A target the limb cannot reach, one too close to fold to, or one that is not a
number throws, naming the limb and the point.

- `legTo(pose, side, ankle)`, `legsTo(pose, { near, far })`: the ANKLE on a
  point, the knee bending forward.
- `groundFoot(pose, side, x)`: a flat foot planted, ankle at (x, 0.04).
  `toeDown(pose, side, toeX, foot)` heel raised (foot < 90);
  `heelDown(pose, side, heelX, foot)` toes raised (foot > 90).
- `ankle(pose, side, relative)`: a foot set RELATIVE to its shin: 90 neutral,
  40–60 pointed, 100–115 toes up. Use it on any foot in the air.
- `armTo(pose, side, hand)`: the HAND centre on a point, the elbow bending the
  natural way.
- `racketTo(pose, head, racket)`: the racket's head centre on a point at that
  angle (the arm that holds it follows: the pose's `racketHand`).
- `racketArm(pose)` and `freeArm(pose)`: the side that holds the racket and
  the other one (`armTo(p, freeArm(p), …)` for the toss or the throat, in
  either hand); `jointsOf(pose)` the joints with the racket in the pose's
  hand; `racketFrontOf(pose)` its layer.
- `swapSides(pose)`: the same body with its other side toward the camera:
  near and far swap on every limb, the racket changes hand and its layer
  flips; no joint moves. The pose library's `racketHand: 'far'` is this.
- Contacts, where a ball's CENTRE is when it touches: `ballAt(pose, side,
'laces' | 'inside' | 'sole' | 'toe' | 'thigh', kind)`, `sweetSpot(pose)` for
  the racket in either hand. `footToBall(pose, side, surface, ball)` moves the
  leg so the surface touches a ball that is already there.
- `jointProblems(pose)`: hips, knees, ankles and neck a body cannot make
  (`JOINT_LIMITS`). `armNotes(pose)`: elbows for the eye to judge.

### Conventions

- Facing right unless said otherwise. Near = the side facing the camera, drawn
  in front; for a figure facing right that is its RIGHT side, so a right-footed
  kick uses the near leg and the racket is in the near (right) hand.
- A right-handed partner facing LEFT holds the racket in the FAR hand:
  `d.partner({ racket: true, racketHand: 'far' })` and every pose built with
  `{ facing: -1, racketHand: 'far' }`. A near-hand racket facing left is a
  left-hander.
- Metres, degrees, seconds. The ground is y = 0; a flat foot's ankle is at
  0.04; a ball on the ground is at y = its radius (football 0.11, tennis
  0.065): use `BALL_RADIUS` and `b.ground(x)`, never a number of your own.
- Put a figure key AND a ball key at every contact, with the ball at
  `ballAt`/`sweetSpot` of that very pose. Between keys nothing is exact.
- Angles do not wrap: write the turn you mean. A forehand's racket goes up,
  back, down, forward, over the shoulder and back over the top: +360° a
  stroke, which the format allows at the loop's seam.

## Framing

The app's list shows each animation on a card 340 points wide, so the
figures must not be tiny. Keep the view as narrow as the drill allows: at
most 9 m wide with one figure (6–8 m is better), at most 12 m with two. When
the real distances do not fit (a partner across a court, a lob, a serve to
the net), compress them: put the partner closer, draw the lob lower, leave
the net out of the frame. Say what you compressed in the drill's header
comment (`The view is 11 m: the partner stands 6 m away, not the text's 9.`),
and keep the flights true parabolas for the distances drawn. `sheet.ts` warns
above 9 m (12 m with two figures); the format itself allows 3–30 m. Judge it
with `--size card` and `--poster`.

## The racket: its hand and its layer

- The racket is in the figure's `racketHand`: near for the player facing
  right, far for the right-handed partner facing left. Its poses must hold it
  in that hand: every racket pose of the library takes `racketHand: 'far'`
  (pass `facing: -1` too); for a pose of your own, `swapSides` a near-hand
  one built facing left.
- Its layer (`racketFront`): in front (on top of the near arm) or behind the
  torso (60 % opacity, like a far limb). The default is the hand's: in front
  for near, behind for far, which is right for a racket on the racket arm's
  side. Set `racketFront: false` on a near-hand pose where the racket really
  is on the far side of the body or behind the back: a two-handed
  backhand's take-back (`backhandBack`), a serve's drop (`serveDrop`). Set it
  in a key's pose: it holds for the segment that starts there.
- Change the layer where the racket overlaps neither the torso nor the head
  (out in front, or clear behind), so only its brightness changes, never
  what covers it. A `move` changes it at its arrival by default; `layerAt`
  changes it earlier, at the first in-between from there on. The serve goes behind as it leaves the trophy
  (`move(t, serveDrop(x), { layerAt: 0 })`) and comes to the front at the
  contact; the two-handed backhand comes to the front at the contact
  (`backhandContact` is in front for either hand).
- Check it like a contact: `--from` / `--to` around the change; no body part
  may pop in front of or behind it.

## The poster

Every drill sets `d.poster(t)`: the still the app shows under Reduce Motion
and before the animation starts, and the preview page's thumbnail. Pick the
contact (the ball on the foot or the strings) or the pose that tells the
drill best, and look at it with `--poster` (card size): without one the app
shows 0.4 · duration, which is rarely the moment.

## Timing: read the speed strips

```
figures[0] racket head  ▁▃▅▆▇▆▄▄▂▂▁  ▁▁▂▂▂▂▂▂▂▂▁▁  ▁▂▃▃▄▆▆▆▆▆███▇▆▆▅▄▄▃▃▂▂▁  ▂▅▅▅▅▄▂▁ 5.9 m/s
```

A believable strike has, in this order: a calm preparation (a take-back, a
back-swing) clearly slower than the strike; often a short stillness when
loaded; a strike that ACCELERATES into the contact, so the tallest bar is at
the ball; a follow-through that decelerates from there; a recovery. Things to
catch:

- The tallest bar on a back-swing or a take-back: the preparation is too
  quick (spread it over more time).
- Bars shrinking into the contact: the foot or racket slows into the ball. Use
  `in` into the contact, and keep the last stretch short.
- A jump just after the contact: an `out` follow-through starts at twice its
  average speed, so a long follow-through arc after a short strike speeds up
  after the ball. Make it longer in time, or the strike faster.
- A gap where nothing moves: an `inOut` move stopped the body mid-action; use
  `linear`/`in`/`out` through passing poses.
- A planted foot's ankle strip must be blank while it bears weight.
- Speeds are in loop time: at `slow: 2` a 16 m/s real racket shows 8.

## Checking a contact

1. Find the contact time: it is the time of the figure key and the ball key
   you put there.
2. `npx tsx scripts/drills/sheet.ts <id> --at <t> --view=<x0>,<x1>` with a view
   2–3 m wide around the contact (add `,<y0>` for one high up). The ball must
   touch the surface exactly: not a gap, not sunk into the foot or the racket.
3. A short range just before and after (`--from t−0.1 --to t+0.15 --frames 8`):
   before, the striking surface approaches from behind and the ball from the
   other side; after, the ball leaves along its new line and the foot or
   racket never passes back through it. A racket that sweeps up past the ball
   reads as a swat: let it extend toward the target before it rises.

## The quality bar

Judge by looking, frame by frame. Every answer must be yes:

- Does it read instantly as that drill, and does it show what the text says
  (the cues step through the text as the action happens)?
- Are the proportions human and the joints possible (no `!`, every `?` judged)?
- Do the feet stay planted while bearing weight: no sliding, floating or
  sinking (no skate report)?
- Does the ball touch the foot or racket exactly at contact?
- Is the flight physical: slowing at the top (true parabolas), bounces losing
  height (`e` 0.7–0.8 on a court, 0.5–0.7 on grass), walls keeping 50–75 % of
  the speed, rolls slowing?
- Is the timing natural (the speed strips): a slower preparation, the
  quickest motion at the contact, a slowing follow-through, a recovery?
- Is the loop seamless (play it twice in your head across the seam)?
- Does it read at card size (`--size card`): the action big enough to see,
  the view at most 9 m (12 m with two figures), anything compressed said in
  the header?
- Does the poster (`--poster`) show the drill in one still?
- Does the racket pass behind the body only where it should, in the hand it
  should, and change layer without a jump?

## Common mistakes

- Feet sliding between two keys that plant them in the same spot: use `move`.
- A foot folded back on its shin (`ankle reaches 172°`): absolute foot angles
  must follow the shin; set feet in the air with `ankle(pose, side, relative)`.
- A toe scraping as a foot lifts off: an `out` move lifts it at a shallow
  angle; lift off with `inOut` or more `keys`.
- Both feet changing place in one `move`: the figure hops.
- An angle that spins the long way: 300 and −60 are the same pose but not the
  same motion. Write the turn you mean; check the in-betweens.
- A ball that is near, not on, the contact: put both keys at the same t and
  the ball at `ballAt`/`sweetSpot` of that pose.
- A flight with a hand-made `arc` that hangs or drops too fast: let `fly`
  compute it from the time, and choose the times from speeds.
- A side view cannot show a foot turned out or a body turned side-on: show it
  with what the rig can draw (toes up and a short swing for an inside pass, the
  free arm reaching across for a unit turn) and let the text say the rest.
- The racket head over the face. A racket carried back upright at chest
  height must cross the head in a side view; carry it back pointing back and
  up, head behind the hands, and the crossing lasts under 0.1 s
  (`tn-wall-forehand`). The same holds as it comes back over the top. Where
  the racket really is behind the head (over the far shoulder), drawing it
  behind (`racketFront: false`) is the other way out.
- A partner who is left-handed by accident: a racket figure facing left
  without `racketHand: 'far'`. The kit refuses a far-hand pose on it, and a
  near-hand pose on a far-hand figure.
- A view as wide as the court: tiny figures on the card. Compress (above).
- The free hand jammed against its own shoulder (`? far elbow folds 170°`):
  put it on the racket's throat or out in front for balance.
- More than 32 KB of JSON: too many keys; `move` with fewer in-betweens.

## Building

`npx tsx scripts/drills/build.ts --partial` while drills are being made: only
drills with both a text and an animation, and a text without `bg` borrows `en`
(printed in yellow: such a file must not be released). Without `--partial`
every text needs an animation and every animation a text, and any problem
writes nothing. Both modes check the content rules and validate every
animation. The fixtures hold, per drill, the animation exactly as the content
file has it and its samples at k·duration/8 (k = 0…8) and 0.37·duration, each
time rounded to 1e-6 before it is sampled, every number rounded to 1e-6, for
the iOS port; a racket figure's frames carry its layer (`racketFront`).
`fixtures/contract.samples.json` holds the same for `content.ts`
`contractAnimation`, which is not a drill: a far-hand partner, layers that
change on a sample time, a hidden ball, every easing. Running the build twice
writes the same bytes. After any change to `src/lib/drills/motion.ts`,
rebuild and say so: the fixtures are the iOS contract. `--texts <dir>` and
`--out <dir>` point it elsewhere for a dry run.
