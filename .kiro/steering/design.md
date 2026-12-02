---
inclusion: always
---

# Visual language

Dreamcore meets gothic etching. A dark room, fine engraved lines, an old museum label. Restraint is the whole effect: few elements, slow motion, exact detail. The eyes are the brightest things on screen and seem to float in the dark. They are individuals: no two are identical, and they react to the visitor. If a choice looks like a Halloween store, undo it.

## Palette

| Role | Hex | Use |
|---|---|---|
| Void | `#07060a` | vignette edge, pupils' surround, darkest ground |
| Wall wash | `#0e0c14` | bar and popup background |
| Bone | `#d9d2c3` | primary text, hairlines (at 25% for etching) |
| Dim ink | `#8b8577` | secondary text |
| Sclera | `#e8e2d4` at 85% | eye whites |
| Pupil | `#050406` | |
| Paper | `#d8cfb8` | specimen label |
| Label ink | `#2a2620` | text on paper (contrast above 10:1) |

Iris by category (color is never the only signal, see pupil shapes):

| Category | Iris | Pupil shape | Striation |
|---|---|---|---|
| advertising | rust `#b3402f` | round | radial spokes |
| analytics | tarnished gold `#c9a14a` | round | concentric rings |
| session recording / fingerprinting (id `replay`, shown to people as "session recording") | violet `#7a5cc2` | vertical slit | fine cross-hatch |
| social | verdigris `#3f8f8a` | horizontal oval | radial spokes, sparse |
| other | ash `#8b8577` | small round | none |

Page treatment while the overlay is open: a fixed layer covering the whole viewport (fixed and sticky page headers included, because the host sits above them) with `backdrop-filter: saturate(0.4) brightness(0.22)`, so the page is a dim shape in the dark. On top: a heavy radial vignette that starts at about 30% of the radius and reaches void at 92% opacity at the corners, plus static film grain (SVG `feTurbulence`, rendered once, low opacity). Never animate the grain. Page text must still be faintly readable in the middle, never pitch black.

## Eye anatomy (back to front)

Draw in a local coordinate system where the eye is `2r` wide, centered at the origin.

1. **Bloom and shadow**: a soft radial layer of radius `1.6r` behind the eye. A faint warm light (ivory, at most 18% opacity) at the middle fades to a void shadow at the rim, so the eye reads as lit in the dark. No blur filters, only gradients. Never a game-HUD glow.
2. **Sclera**: almond path from `(-r,0)` to `(r,0)`. Default control points: upper `(-0.35r,-0.70r)` and `(0.35r,-0.70r)`, lower `(0.35r,0.55r)` and `(-0.35r,0.55r)`. Each eye varies these by up to about 15% (opening height, and how far the peak sits to one side), seeded by the tracker id. The fill is a soft radial gradient: warm ivory in the middle falling into shadow at the corners. No outline of any kind, only a hairline at bone 25%. Fine etched hairlines inside, stroke 0.5px, bone at 25%, following the lids. Eyes with `r >= 34 px` also get a few faint, thin red veins from the corners (stroke about 0.4px, `#9b3a30` at 35%), different for every eye.
3. **Iris**: radius `0.40r`. A radial gradient from a lighter tone at the pupil to a darker tone at the rim, fine radial fibres of uneven length (seeded per eye), the category striation on top (spokes, rings or cross-hatch), and a darker limbal ring (stroke `0.05r`).
4. **Pupil**: shape by category, base size 42% of the iris radius. A wet specular highlight: a small sharp bone dot (80%) and a softer, larger one beside it. The highlight is the light source and moves only about half as far as the iris, so the eye looks wet.
5. **Lids**: soft dark rims around the opening, drawn as gradients that are darkest at the lash line and fade away outward (no hard black band). A crease line above the upper lid (bone at 14%). Eyes with `r >= 34 px` get a few fine lashes on the upper lid. Lids animate blink, open and close by changing one openness value in `[0, 1]`. Closed means a single curved seam line, nothing else.
6. **Individuality**: every eye is rotated by its own tilt of -12 to 12 degrees, seeded by the tracker id. The same site always draws the same eyes.

- Iris and pupil move together. Travel is clamped to an ellipse inside the almond: at most `0.32r` horizontally and `0.18r` vertically from center, measured along the eye's own (tilted) axes.
- Radius from request count: `r = RMIN + (RMAX - RMIN) * ln(1 + n) / ln(1 + NCAP)` with `RMIN = 18`, `RMAX = 90`, `NCAP = 300`, `n` clamped to `NCAP`. Under tight viewports a single scale factor shrinks all eyes together, so order is preserved.
- Eyes gather in groups along the edges, in the corners and in the gutters of the page's main content, with uneven spacing and a few loners. The middle of the viewport stays calm: an ellipse of about 40% of the width and 36% of the height around the center is avoided unless nothing else fits. Larger eyes sit at the heart of a group and smaller ones around them. Each eye reserves a hover envelope of `1.12r` plus 6 px so nothing touches when one widens. Nothing overlaps the counter bar.
- The "others" eye (when more than 60 trackers) is drawn like any other eye in ash, with a faint second lid line to suggest many.

## Motion rules

- **Opening**: the scene fades in over 900 ms. Each eye's lid parts over 1.2 to 2.4 s with a random start delay up to 2.5 s, ease-out. Biggest eyes tend to open last, so the crowd builds.
- **Pupils**: follow the cursor with a per-frame lerp. Each eye has its own lerp between 0.06 and 0.14 (seeded), so the crowd turns a beat apart instead of in unison. With no cursor movement for 3 s, a slow idle drift on a smooth noise path.
- **Nearness**: when the cursor comes within `2r` of an eye, that eye's pupil constricts (down to 72% of its size at the eye's edge) and the eye widens up to 6%, both easing in smoothly with distance.
- **Blink**: each eye blinks every 3 to 9 s, randomized per eye, 140 ms. Never synchronized. Occasionally (about 1 in 8) a slow double blink.
- **Hover**: the eye widens 12% in 160 ms. Keyboard focus gets the same widening, a 15% pupil dilation and a bone focus ring. With the pointer the constriction from nearness stays in charge, so the pupil never flickers between two states.
- **Poke**: a click makes the eye flinch first, for about 250 ms: the lids squint fast to about 30% openness and recover, with a tiny shudder (at most 4% of `r`). The specimen label appears when the flinch ends. Reduced motion skips the flinch.
- **Label**: after the poke the specimen label fades in beside the eye in 200 ms, anchored so it never leaves the viewport.
- **Close**: the lids squeeze shut in 400 ms with an ease-in-out, the whole eye pressing in by up to 6% and a tiny shudder at the end, then a faint wisp of dust drifts off the seam and the eye settles to a closed seam line at 50% opacity. No overshoot, no spring. Close-all is a wave: the eyes shut in order of their distance from the counter bar (about 0.55 px per ms, at most 3.6 s in total, each eye with up to 60 ms of seeded jitter), so it ripples across the room. Then the room darkens a further step and the sound fades out over 1.5 s. The end state is calm, not triumphant.
- **Reduced motion** (`prefers-reduced-motion: reduce`): no staggered opening (all open at once with a 200 ms fade), no idle drift, no blinking, no dust. Pupils follow the cursor directly without easing. State changes use simple 150 ms fades.
- Only `transform`, `opacity` and lid-path updates animate. Nothing may cause layout.

## Typography

- Labels and text: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`. Small caps for category names, italic for plain-words descriptions.
- Domains only: `ui-monospace, "SF Mono", Menlo, Consolas, monospace` at 0.9em.
- Counter: small caps, `letter-spacing: 0.12em`, bone on wall wash.
- No web fonts, no remote fonts, no icon fonts. Base size 15 px in the card and popup, 13 px for the bar.
- No emoji anywhere in the UI.

## Specimen label (card)

Aged paper `#d8cfb8` with a thin double-rule border in label ink at 60%, subtle paper grain from SVG noise, a very slight rotation of at most 0.6 degrees. Maximum width 320 px.

Order of content:

1. Company name as the title (serif, 18 px).
2. Category in small caps, then the plain-words sentence in italic.
3. Domain list in monospace (this tracker first, then siblings seen on this page).
4. "Requests on this page: N".
5. "Also watching you at: a.com, b.com, +3 more". Empty state: "Not seen on any other site you have visited since you installed this."
6. One action: "Close this eye". After closing, the same slot says "This eye is closed."

## Counter bar

A slim bar anchored bottom-center, wall wash at 85%, bone text, thin top rule. Contents: counter text, "Close them all", a sound toggle ("Sound: off"), "Manage" (opens settings), "Done". It occupies a reserved rectangle that the layout keeps clear of eyes. States:

- Eyes open: `37 eyes on this page · 12 companies`
- Some closed: `30 of 37 eyes open · 12 companies`
- All closed: `All 37 eyes are closed.`
- Nothing found: `No known trackers contacted this page.`
- Singular forms: `1 eye on this page · 1 company`.

## Popup and settings page

Same language, no overlay: wall wash background, a list of companies, each row with a small drawn iris dot in category color, the company name, category in words and the number of domains and requests. Blocked list with an "Open again" control. Footer: sound toggle, "Forget everything we remember" (history only), the dataset credit line.

## Audio (optional, off by default)

- A 55 Hz sine hum with a 0.07 Hz gain LFO, plus a quieter 110 Hz partial, through a low-pass at 400 Hz.
- When an eye opens: a short band-passed noise burst (center around 1.8 kHz, 400 ms, soft attack and release) panned slightly toward the eye's horizontal position. It should read as a breath, not a word.
- Master gain at most `0.08`. No samples, no files. Fade out over 1.5 s when the overlay closes or when the last eye shuts.
- The AudioContext starts only after a user gesture. If the browser keeps it suspended, resume it on the first pointer interaction inside the overlay.

## Accessibility

- Each eye is a focusable element with `role="button"` and an `aria-label` such as `Google, advertising, 23 requests. Press Enter for details.`
- The counter is an `aria-live="polite"` region. Escape closes the label first, then the overlay.
- Text on paper and on wall wash meets contrast 4.5:1. Category is always also stated in words.

## Avoid

Pumpkins, bats, ghosts, skulls, spiderwebs, blood, drips, cartoon or "horror" fonts, neon green or orange, jump scares, loud or sudden sound, emoji, glow effects that look like a game HUD, bouncing or springy easing, anything that blinks in unison, and any text that makes the user feel stupid or afraid.
