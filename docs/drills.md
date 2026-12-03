# Drills («Тренировка» in Профил)

Owner, 2026-12-03: Профил gets a third chip, «Тренировка» (personal training),
after «Прогрес» and «Мачове». It shows «Упражнения» (drills) for the sport on
the header pill: 12 for football and 12 for tennis to start. Mostly solo, a few
marked «с партньор». Each drill has a short looping animation of a figure seen
from the side, showing the technique. The owner reviews every drill on a
preview page before release. App only: the owner decided (2026-12-03)
there is no web version.

## Where things live

| What                                                            | Where                                           |
| --------------------------------------------------------------- | ----------------------------------------------- |
| Drill texts and metadata (authoring source)                     | `scripts/drills/texts/<sport>.json`             |
| Drill animations (authoring source, one script per drill)       | `scripts/drills/anim/<sport>/<id>.ts`           |
| Authoring toolkit (rig IK, pose library, contact sheets, build) | `scripts/drills/`                               |
| Runtime: types, sampler, validator (pure TS, browser-safe)      | `src/lib/drills/motion.ts`                      |
| Runtime: one frame as SVG (pure TS, browser-safe)               | `src/lib/drills/svg.ts`                         |
| Content rules, one for build and server (pure TS, browser-safe) | `src/lib/drills/content.ts`                     |
| Server: the loader and `drillsFor`                              | `src/lib/sports/drills.ts`                      |
| API route (below)                                               | `src/app/api/v1/sports/[sport]/drills/route.ts` |
| Guardrail: content files keep the rules, the spec mirrors them  | `tests/guardrails/drills.test.ts`               |
| Built content the server serves (generated, committed)          | `src/content/drills/<SPORT>.json`               |
| Golden samples for the iOS port (generated, committed)          | `scripts/drills/fixtures/<SPORT>.samples.json`  |
| Golden samples of every rule, whatever drills exist (generated) | `scripts/drills/fixtures/contract.samples.json` |

`npx tsx scripts/drills/build.ts` turns texts + animation scripts into the
content files and the fixtures. Never hand-edit the generated files.

## Content file (`src/content/drills/<SPORT>.json`)

```json
{
  "sport": "FOOTBALL",
  "drills": [
    {
      "id": "fb-wall-pass",
      "partner": false,
      "level": "easy",
      "minutes": 8,
      "equipment": ["ball", "wall"],
      "bg": { "title": "…", "goal": "…", "steps": ["…"], "tips": ["…"], "safety": "…" },
      "en": { "title": "…", "goal": "…", "steps": ["…"], "tips": ["…"], "safety": "…" },
      "sources": ["https://…"],
      "animation": { "format": "playerz-figure/1", "…": "…" }
    }
  ]
}
```

Rules (`src/lib/drills/content.ts`: the build holds every drill to
`drillProblems`; the server's loader and the guardrail hold every file to
`drillsFileProblems`, which is `drillProblems` for each drill plus the file's
own rules):

- The file is `{ "sport", "drills" }`, named for its sport (`FOOTBALL.json`
  holds `"sport": "FOOTBALL"`). `sport` is a sport with drills, one that has an
  id prefix (`DRILL_ID_PREFIXES`); `drills` holds at least one drill. Neither
  the file nor a drill has a field this section does not name: the build
  drops the authoring-only ones.
- `id`: `^[a-z0-9-]{3,48}$`, unique in the file; football ids start `fb-`, tennis `tn-`.
- `level`: `easy` | `medium` | `hard`. `minutes`: an integer, 3–30.
- `equipment`: a non-empty subset of `ball`, `cones`, `wall`, `goal`, `racket`,
  `balls` (several tennis balls / a basket), `target`, `ladder`, `hurdles`, `net`.
  The app words them; the file never does.
- `bg` and `en` have the same shape: `title` (at most 32 characters), `goal`
  (one sentence, at most 160), `steps` (2–5, each at most 160), `tips` (0–3,
  each at most 140), `safety` (optional, at most 160). Both languages have the
  same number of steps.
- Bulgarian is plain and short (owner rule): everyday words, short sentences,
  «ти» imperative («Подай…», «Спри…»), like the rest of Профил. No letter
  Bulgarian does not use: `/[ыэё]|ь(?!о)/iu` (`RUSSIANISM`, src/lib/i18n/russianism.ts,
  which the facts use too).
- `sources`: at least one `https://` page that describes the drill.
- `animation`: valid `playerz-figure/1` (below); any `cues[].step` is a valid
  index into `steps`.

## Animation format `playerz-figure/1`

A loop of a few seconds: one or two figures seen from the side, balls and static
props, on a ground line. All lengths are metres, all angles degrees, all times
seconds. World axes: x to the right, y up, the ground is y = 0.

```json
{
  "format": "playerz-figure/1",
  "duration": 6,
  "poster": 2.4,
  "view": [-1.5, 6.5],
  "surface": "grass",
  "props": [{ "kind": "wall", "x": 5.2 }],
  "figures": [{ "role": "player", "racket": false, "keys": [/* Key… */] }],
  "balls": [{ "kind": "football", "keys": [/* BallKey… */] }],
  "cues": [{ "t": 0, "step": 0 }]
}
```

- `duration`: 3–12. One loop; the app plays it again and again.
- `poster` (optional): seconds in `[0, duration)`, the moment that best shows
  the drill as a still (the contact, or the most telling pose). The app shows
  that frame under Reduce Motion and before the animation starts; the preview
  page uses it for thumbnails. When absent the poster is `0.4 · duration`
  (computed, not rounded).
- `view`: `[xMin, xMax]`, 3–30 m wide (the authoring rule is narrower: see
  "Authoring notes"). The frame is 16:9, so its height is
  `(xMax − xMin) · 9/16`; the ground line sits at 80 % of the height from the
  top, so the frame shows y from `−0.2·H` to `0.8·H`.
- `surface`: `grass` | `turf` | `clay` | `hard` | `indoor` (the ground band's colour).
- `figures`: one or two; exactly one `role: "player"`, at most one `"partner"`.
  `racket: true` puts a racket in one hand and requires a `racket` angle on
  every key; `racketHand` (`"near"` | `"far"`, default `"near"`, allowed only
  with `racket: true`) names the hand. A figure with `racket: false` has no
  `racketHand`, and no `racket` angle or `racketFront` on any key.
- Handedness: near is the side facing the camera, so the near hand of a
  figure facing right is its right hand and of a figure facing left its left
  hand. A right-handed player facing right holds the racket in the near hand;
  a right-handed partner facing left holds it in the far hand
  (`"racketHand": "far"`). A figure facing left with a near-hand racket is
  left-handed.
- `balls`: 0–3, `kind` `football` | `tennis`.
- `props` and `balls` are lists, empty for none; `cues` may be left out. A
  field the format does not name is an error, so a typo cannot pass silently.
- `cues` (optional): from `t` on, step `step` (0-based) of the drill's text is
  the one being shown. Sorted by `t`, `t` in `[0, duration)`.

### Figure keys

```json
{
  "t": 0.0,
  "x": 0.0,
  "y": 0.91,
  "facing": 1,
  "torso": 4,
  "head": 0,
  "nearUpperArm": -12,
  "nearForearm": 10,
  "farUpperArm": 14,
  "farForearm": 30,
  "nearThigh": 0,
  "nearShin": 0,
  "nearFoot": 90,
  "farThigh": 0,
  "farShin": 0,
  "farFoot": 90,
  "racket": 120,
  "racketFront": false,
  "ease": "inOut"
}
```

- `t`: the first key is 0, the last is `duration`, strictly increasing.
- `x`, `y`: the pelvis in the world.
- `facing`: +1 faces right, −1 faces left; every key holds one of the two.
  Interpolated like a number, so a turn passes through 0 (the figure squeezes
  flat for an instant): that is how a turn is drawn.
- Angles are ABSOLUTE (not relative to the parent bone), in the figure's own
  frame, where "forward" is the way it faces:
  - `torso`, `head` point up: 0 is straight up, positive leans forward.
    Direction = (sin θ, cos θ).
  - Every other bone points down: 0 is straight down, positive swings forward,
    90 is horizontal forward, 180 straight up, −90 horizontal backward.
    Direction = (sin θ, −cos θ). That covers `nearUpperArm`, `nearForearm`,
    `farUpperArm`, `farForearm`, `nearThigh`, `nearShin`, `nearFoot`,
    `farThigh`, `farShin`, `farFoot` and `racket`.
  - So a flat foot pointing forward is 90, a pointed foot (striking with the
    laces) about 20–40, a heel-down toes-up foot about 120.
  - "Near" is the side facing the camera, drawn in front; "far" is behind.
- `racketFront` (optional, only on a figure that holds a racket): the
  racket's layer for the segment FROM this key to the next. `true` draws it
  on top (after the near arm); `false` behind the torso (after the far arm
  and leg, before the torso). When absent: `true` for a near-hand racket,
  `false` for a far-hand one. Discrete, like a ball's `hidden`: never
  interpolated; the segment's start key decides.
- `ease` (optional, default `linear`): the easing of the segment FROM this key
  to the next. `in` = s², `out` = 1 − (1 − s)², `inOut` = s²(3 − 2s).
- Interpolation: every number (x, y, facing, each angle) is interpolated
  linearly in the eased fraction. Angles do not wrap: write continuous values.
  A segment runs from its key's `t` up to the next key's: at a key's own time
  the segment that starts there applies (it matters only for the discrete
  fields, a ball's `hidden` and a key's `racketFront`).
- Time: a frame at time t shows t folded into `[0, duration)`: the remainder
  of t / duration with the sign of t (JS `%`, Swift `truncatingRemainder`),
  plus the duration when negative; 0 when that rounds up to the duration, and
  0 for a t that is not a finite number.
- The loop is seamless: the last key equals the first on every field but `t`,
  `ease` and `racketFront` (the last key starts no segment, so those two are
  never used), except that an angle may differ by whole turns (488 at the end
  of a loop that starts at 128 draws the same pose, since `t` wraps): a racket
  that circles once per stroke, or an arm circle, can loop.

### Ball keys

```json
{ "t": 0.0, "x": 0.55, "y": 0.11, "arc": 0.0, "hidden": false, "ease": "linear" }
```

- Same `t` rules as figure keys; seamless loop on `x` and `y`.
- From key i to key i+1, with s = ease_i(u), u the time fraction:
  `x = lerp(xi, xi+1, s)`, `y = lerp(yi, yi+1, s) + 4 · arc_i · s · (1 − s)`.
  `arc` (≥ 0, ≤ 6) is the extra height at the segment's middle: a flight.
- A ball on the ground has its centre at y = its radius: 0.11 for a
  football, 0.065 for a tennis ball.
- `hidden: true` hides the ball for the segment that starts at this key.
- Drawn radius: football 0.11; tennis 0.065 (about twice life size, so it
  reads on a phone).
- Rotation, for the drawing only: `rot = −x / r` radians.

### Props (static)

| kind     | fields                                                                                          | drawn as                                                                |
| -------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `cone`   | `x`                                                                                             | an orange cone, 0.23 tall                                               |
| `disc`   | `x`                                                                                             | a flat marker on the ground                                             |
| `wall`   | `x`, `side` (`right`/`left`: where the wall's body is; default `right`), `height` (default 2.4) | a wall whose face is at `x`                                             |
| `goal`   | `x`, `side` (where the net is; default `right`)                                                 | the near post at `x`, 2.44 high, the net sloping 1.6 back to the ground |
| `net`    | `x`                                                                                             | a tennis net, 0.914 high                                                |
| `line`   | `x`, `x2`                                                                                       | a court line on the ground                                              |
| `target` | `x`                                                                                             | a ring on the ground                                                    |
| `ladder` | `x`, `x2`                                                                                       | agility-ladder rungs on the ground, every 0.45                          |
| `hurdle` | `x`                                                                                             | a mini hurdle, 0.2 high                                                 |
| `basket` | `x`                                                                                             | a basket of tennis balls                                                |

### The rig

Bone lengths (metres): pelvis→neck 0.52; pelvis→shoulder 0.48 (along the
torso); neck→head centre 0.17 (along the head), head radius 0.11; upper arm
0.29; forearm 0.26; hand centre = wrist + 0.03 along the forearm, hand radius
0.04; thigh 0.44; shin 0.43; ankle→toe 0.17 along the foot; heel = ankle − 0.05
along the foot. Both legs start at the pelvis, both arms at the shoulder.

A flat foot's centre line is 0.04 above its sole, so standing straight the
pelvis is at y = 0.44 + 0.43 + 0.04 = 0.91.

Racket (when held): along the racket's direction d from the grip G, the hand
centre of the arm `racketHand` names (the near hand when absent): butt =
G − 0.07·d, throat = G + 0.30·d, head = an ellipse centred at G + 0.46·d with
semi-axes 0.16 along d and 0.12 across.

Forward kinematics, in the figure's own frame (x forward, y up), then to the
world with X = x_pelvis + facing · x_local, Y = y_pelvis + y_local:

```
up(θ)   = (sin θ,  cos θ)        down(θ) = (sin θ, −cos θ)
pelvis   = (0, 0)
neck     = pelvis + 0.52·up(torso)        shoulder = pelvis + 0.48·up(torso)
head     = neck + 0.17·up(head)
elbow    = shoulder + 0.29·down(upperArm)  wrist = elbow + 0.26·down(forearm)
hand     = wrist + 0.03·down(forearm)
knee     = pelvis + 0.44·down(thigh)       ankle = knee + 0.43·down(shin)
toe      = ankle + 0.17·down(foot)         heel  = ankle − 0.05·down(foot)
grip G   = the near hand, or the far hand when racketHand is "far"
d        = down(racket)
butt     = G − 0.07·d    throat = G + 0.30·d    head = G + 0.46·d
axis     = (facing · d.x, d.y)                  (the world direction of d)
```

### Drawing (both renderers)

`src/lib/drills/svg.ts` draws one frame and is the reference look; the iOS
Canvas renderer copies it shape for shape. Every number below is exported
(`COLORS` and the rig in `motion.ts`, `DRAWING` in `svg.ts`).

- The frame: s = width / (xMax − xMin) pixels a metre, px = (x − xMin)·s,
  py = 0.8·height − y·s. Every length is in metres and scales with s; only the
  ground line keeps at least 1 px.
- The stage is always dark, in both app themes: background `#15141D`, the
  ground band below y = 0 a vertical gradient in the surface's colours (grass
  `#2C5338`→`#1A2E21`, turf `#1E5A4A`→`#14322A`, clay `#6E3B2A`→`#3B2119`, hard
  `#2A4C78`→`#192B45`, indoor `#5B4633`→`#33281E`), a thin light line on y = 0
  (white at 42 %, 0.025 wide).
- A pictogram athlete: every bone a round-capped stroke (torso 0.16 wide,
  upper arm 0.085, forearm 0.075, thigh 0.125, shin 0.10, foot 0.08, drawn
  heel → toe), the head a disc, the hand a disc. Order: far arm, far leg, the
  racket when it is behind (`racketFront` false), torso, head, near leg, near
  arm, the racket when it is in front. The far arm and far leg are one layer
  at 50 % opacity (their own overlaps do not darken). The near arm has a
  0.022 outline in the stage colour (its three shapes drawn 0.044 wider
  first), which is what separates it from the torso it crosses.
- The player in the brand gradient, gold `#E0A440` at the head to rose
  `#D9667A` at the feet; a partner in lavender `#BCAAFF` to `#8E7CE0`. The
  gradient is vertical, from the top of the head (head centre + 0.11) to the
  lowest sole (lowest ankle, toe or heel − 0.04), so it follows a crouch.
- The racket: a light shaft butt → throat (`#F1EEF9`, 0.032), a dark grip from
  the butt 0.17 along it (`#3B3650`, 0.044), and the head: the unit circle
  mapped by head + u·0.16·axis + v·0.12·across, across = (facing·cos θ, sin θ),
  so a turn squeezes it like every point; rimmed `#F1EEF9` 0.026 wide, the
  strings the same colour at 16 %. In front it is opaque; behind the torso
  the three shapes are one layer at 60 % opacity (their own overlaps do not
  darken): dimmer, like the far limbs, still clearly the racket in the hand
  that holds it.
- A soft shadow under each figure and each ball: an ellipse on the ground line
  filled with a radial gradient (black at 70 %, 42 % halfway, 0 at the rim). A
  figure's is centred between its outermost heel, ankle and toe points, with
  semi-axes half their spread + 0.16 and 0.06, and fades as the feet rise
  (opacity 1 − lowest sole height / 1.2, at least 0.35); a visible ball's has
  semi-axes r·(1.2 + 0.25·h) and 0.38·r and fades as it rises (1 − h / 2.5, at
  least 0.2), h = its height above resting.
- Balls are drawn last, on top, turned by `rot` (a screen whose y points down
  turns by −rot): a football white `#F4F3F8` with a dark `#2A2734` rim, a
  central pentagon and five seams to the rim; a tennis ball optic yellow
  `#D9EE45` with two facing white seams, on a halo drawn just before it: a
  disc of radius 2.2·r (0.143) at the ball's centre, filled with a radial
  gradient of `#D9EE45` from 25 % opacity at the centre to 0 at the rim. A
  football has no halo.
- Props in the order given, before the shadows: a cone orange `#F0893C` with a
  white band; a disc a yellow `#F2C94C` dome; a wall `#2B2937` with faint
  courses every 0.3 and a `#5E5974` face and top edge; a goal's white post with
  the net a faint triangle; a tennis net a post with white tape; a line a white
  strip under the ground line; a target a red `#E8586B` ring; a ladder yellow
  rungs every 0.45; a hurdle a yellow upright and bar end; a basket a wire box
  of tennis balls. Their exact sizes are in `svg.ts`.

### Validation (`validateAnimation`)

Everything above (`racketHand` and `racketFront` only on a figure with a
racket and of their kinds, `poster` in `[0, duration)`), plus: every joint
stays above the ground at 30 samples a second (t = 0, 1/30, … below the
duration; feet: ankle, toe and heel centre at least 0.015 above y = 0; every
other joint at least 0.05, the racket's butt, throat and head centre
included; a visible ball's centre at least its radius − 0.015); props sit
inside the view ± 2 m; the JSON (compact, UTF-8) is at most 32 KB. Problems are sentences that name the field
(`figures[0].keys[3].t is not after keys[2].t`), as the facts loader's are.

### Golden samples (the iOS port)

`scripts/drills/fixtures/<SPORT>.samples.json` holds, per drill, its
`animation` and `samples`: `{ "at": seconds, "frame": … }` for
`at = k·duration/8`, k = 0…8 (k = 8 wraps: its frame is k = 0's), and
`0.37·duration`. A frame is `sampleAnimation(animation, at)`:
`{ t, figures: [{ role, facing, racketFront, key, joints }], balls: [{ kind, x, y, visible, rot }] }`,
`t` the time folded into the loop, `racketFront` (only for a figure that
holds a racket) the racket's layer at `t`, resolved (the start key's
`racketFront`, or the hand's default), `key` the interpolated pose (numbers
only: no `t`, `ease` or `racketFront`), `joints` every point of the rig as
`[x, y]` (with `racket: { butt, grip, throat, head, axis }` when one is held,
`grip` the centre of the `racketHand` hand). Each `at` is rounded to 1e-6
first and the frame sampled at exactly that time, from the `animation`
exactly as the file holds it (a ball's `visible` and a racket's `racketFront`
change at a key: a time a hair either side would disagree). Every number is
rounded to 1e-6; a port computing in double precision matches every number
within 1e-6 and every other value exactly.

`scripts/drills/fixtures/contract.samples.json` has the same shape for one
animation that is not a drill (`scripts/drills/content.ts`
`contractAnimation`): a near-hand player and a far-hand partner whose layers
change exactly on sample times (1 s and 1.48 s), a hidden ball and every
easing, so a port is checked against those rules whatever drills exist.

`scripts/drills/fixtures/edges.samples.json` covers the sampler's remaining
branches: a figure that turns (facing through 0, with a far-hand racket), a
two-key figure, a layer back to the hand's default, a ball hidden all loop,
and times outside the loop. It is written by `npx tsx scripts/drills/edges.ts`
(not by the build): rerun it whenever `motion.ts` changes, and copy all the
fixture files to playerz-ios `Tests/PlayerzAPITests/Fixtures/drills/`.

## Authoring notes

The workflow is in `scripts/drills/README.md`; these are the rules a drill
is reviewed against.

- Framing. The app's list shows each animation on a small card (340 points
  wide), so the figure must not be tiny: keep the view as narrow as the drill
  allows, at most 9 m wide with one figure (6–8 m is better) and at most 12 m
  with two. Where the real distances do not fit, compress them (a partner
  8 m away drawn at 6, a lob drawn lower) and say so in the drill's header
  comment. The validator's 3–30 m stays the format's limit; `sheet.ts` warns
  above 9 m (12 m with two figures).
- Poster. Set `poster` on every drill: the contact (ball on the foot or the
  strings), or the pose that tells the drill best. `sheet.ts <id> --poster`
  draws it at card size.
- Racket layer. A racket passes behind the body only where it really is on
  the far side of the body or behind the back: a backhand's take-back, a
  serve's drop, the right-handed partner's racket (far hand, behind by
  default). Change the layer at a key where the racket overlaps neither the
  torso nor the head, so only its brightness changes, never what covers it.

## API

`GET /api/v1/sports/{sport}/drills?locale=bg|en`: operation `getSportDrills`
(tag `Sports`) in `openapi/playerz-v1.json`. The route is
`src/app/api/v1/sports/[sport]/drills/route.ts`; what it answers is
`drillsFor` in `src/lib/sports/drills.ts`.

```json
{
  "data": {
    "sport": "FOOTBALL",
    "sports": ["TENNIS", "FOOTBALL"],
    "drills": [
      {
        "id": "fb-wall-pass",
        "title": "Пасове към стена",
        "goal": "…",
        "steps": ["…", "…"],
        "tips": ["…"],
        "safety": "…",
        "level": "easy",
        "minutes": 8,
        "equipment": ["ball", "wall"],
        "partner": false,
        "animation": { "format": "playerz-figure/1", "…": "…" }
      }
    ]
  }
}
```

- `sport` is the sport asked for. `sports` is every sport that has at least
  one drill, in the sport registry's order (`src/lib/sports/registry.ts`), not
  the files': the pill's choices on «Тренировка».
- `drills` is the sport's drills in the content file's order. `title`,
  `goal`, `steps`, `tips` and `safety` are in the request's language; `safety`
  is `null` when the drill has none, and `tips` may be `[]`. `level`,
  `minutes`, `equipment` and `partner` are the file's, and `animation` is the
  file's `playerz-figure/1` exactly: the app draws it itself. `sources` and the
  other language stay on the server.
- The language is `?locale=` when it is `bg` or `en`, else the `NEXT_LOCALE`
  cookie, else the signed-in account's own, else Bulgarian (`requestLocale`).
  The app sends `locale`.
- Public: no sign-in (`security: []` in the spec, `PUBLIC_PATTERNS` in
  `src/lib/auth/guard.ts`). `Cache-Control: public, max-age=3600` and
  `Vary: Cookie, Authorization`: the drills change only with a deploy, and
  without `locale` the language comes from the cookie or the token.
- 400 `BAD_REQUEST` (`details.field: "sport"`) for a sport key the server
  does not know. A known sport without drills is 200 with `drills: []`, not 404.
  `FOOTBALL5` is one: the app shows `FOOTBALL`'s drills for it, and the server
  only ever answers for the sport asked.
- The server reads `src/content/drills/*.json` once per process, on first use
  (`DRILLS_DIR` points a test elsewhere). A file that breaks a rule of
  "Content file" is left out and logged (`drills left out`, with the file and
  its problems), so one bad file hides one sport; `tests/guardrails/drills.test.ts`
  fails the build on it first.

The OpenAPI schemas: `SportDrillsEnvelope` → `SportDrills` → `Drill` (with
`DrillLevel` and `DrillEquipment`) → `DrillAnimation` → `DrillProp`,
`DrillFigure` → `DrillFigureKey`, `DrillBall` → `DrillBallKey`, `DrillCue`,
and `DrillEase` (a figure or ball key's `ease`). They mirror this document. A
field the format or the file may leave out is optional: `poster`, `cues`,
`racketHand`, a figure key's `racket` (on every key of a figure that holds a
racket), `racketFront` and `ease`, a ball key's `arc`, `hidden` and `ease`, a
prop's `x2` (always on a `line` or a `ladder`), `side` and `height`. Every
other field is required; a drill's `safety` is always there, `null` when the
drill has none. `DrillEquipment` is an open enum (`x-open-enum`): drills for another
sport will add items, and the app should leave out one it does not know
rather than fail the list. The guardrail holds the spec's enums to
`src/lib/drills/content.ts` and `motion.ts`, and every committed file, as the
API serves it, to the schemas.
