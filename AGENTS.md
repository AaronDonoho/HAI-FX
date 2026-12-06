# HAI-FX: working agreement

This file is for any coding agent working in this repository (Claude Code, Codex, Gemini CLI, opencode,
or another). "The agent" below is you. `CLAUDE.md` only imports this file.

An artist and an AI agent build game effects (explosions, hits, pickups, magic...) for **Defold and Godot**,
in **smooth HD and pixel art**, by iterating in layers. The artist hand-tunes and judges; the agent
builds, measures, explains and proposes. Every message between us should point at something
specific: a layer, a parameter, a frame, a pixel, a version. No vague hints, no blind tweaking.

## The loop
1. The agent makes or changes an effect and saves it as a new version in the Studio.
2. The artist opens the Studio, tweaks sliders and colors, pins notes on frames, answers Choices.
   Every edit is autosaved (the `draft` item) and the effect reopens as it was left; **Save** makes a
   version in one click (no name or message; History lists what each version changed).
3. The artist hands work to a round (or says so in chat): **Have <agent> build it properly** under any
   Ask's options (sends the ask, what the in-page Ask tried and the artist's note). Open notes need no
   separate hand-off: every ask carries them (pressing **Ask** with nothing typed works on the notes
   alone). With
   the Studio served by `node tools/serve.mjs`, that starts a round with a command-line coding agent in
   the repo (`--round-agent claude|codex|gemini|opencode|"<command with {prompt}>"`, else the first
   preset installed; the prompt points at this file; log in `<data>/rounds/`); in the browser-only tier
   the artist asks their coding agent in chat. There is one entry point (the Ask box): the artist never
   picks between Ask and a round up front. The agent reads everything (below), restates what it
   understood, makes the next version, replies on each note (a `reply` item) and posts Choices where
   unsure. What a round writes is marked `author: 'agent'` with `agent: <name>` (plan `"agent"`, else
   `$HAI_FX_AGENT`, which serve.mjs sets); items from before say `'claude'` and read the same.
4. When a version is approved: export and verify in both engines. The artist's own effects stay in the data
   folder: nothing of theirs is committed unless they ask for it to become an example (see Repo mirror).

Quick changes don't need a round: the Studio's **Ask** box calls a model from the page (the artist's
own agent, below, for any model; or the built-in Anthropic API client: `claude-opus-5-5` by default,
adaptive thinking, effort `medium`, `high` for "build it properly"; through the local server's
credentials, or the API key the artist puts in Settings), gets three options, and shows them
in Compare with what each changed. It works like a small round: it sees a contact sheet of the
effect (and the side reference), and its `preview_option` tool applies an option exactly as the page
will, renders it, and returns what changed, what was ignored and why, shader compile errors and
32x16 brightness maps of four frames, so it checks and fixes options before answering. Tools return
only text, so after that answer the page renders every option on one sheet (a row each: A = now,
then B, C…; four moments) and asks once more with that image: the model fixes what it sees is wrong and
keeps the rest (a revised option that no longer compiles falls back to the first one; "Show now" skips
the look). An
option can patch params, add layers (any catalog type, at a position), remove or move layers, and
say what it `cannot` do. A patch can also set the canvas (`canvas.frames`, `fps`, `size`, `pixelSize`,
`mode`, `pixelColors`, `alphaCut`, `loop`, `tile`, `dither`, within the Setup panel's limits) and change part
of a shader with `{"layer.code": {"edit": [{"old": "text occurring once", "new": "…"}]}}` (one bad edit drops
them all). `preview_option` lists named shader sliders the code never reads (`deadSliders`), and the layer
panel hides sliders its code does not read. Every ask also carries the effect's original brief and the last six asks. The agent decides before its first preview: when a request cannot be done, or is
ambiguous in a way that changes the result (isometric or top-down?), it answers at once with `options: []`
and either `cannot` or one `question` `{text, choices}` (the page shows the choices as buttons and asks once
more with the answer). Every preview that works is a **draft**: the job row shows "See N drafts" while the ask
goes on (taking one ends it), every tool result carries the call count and, every 5th call, a reminder to
show a fresh draft, and if the ask is stopped or fails (out of room, agent error) the last four drafts open
as the options ("Unfinished: …"). When nothing fits, the artist hands it to a round in one tap ("Have <agent> build it properly" sends it at once). Every ask is a `kind: "ask"` item saved the moment it
starts (`status: running`), updated with its options when they arrive (`open`), and with the pick
(`addressed`) or `handedOff: true`; `failed`/`cancelled` otherwise. So options survive reloads,
later asks and phones that sleep: the choice bar and Choices tab reopen them from the database, a
`running` ask whose page went away offers "Ask again", and a call cut off by sleep reruns itself once
the page is visible again. Rounds see every ask, including failed ones.
Asks are **jobs** and run in parallel: each carries its own context (the effect it started on, its sprites,
refs, notes, group, database path), and effects open **in place** (`loadEffect`, no page reload), so an ask
keeps running while the artist works on other effects. The Ask box lists this effect's jobs (Stop / "Show
now"); the header counts jobs elsewhere and the gallery marks those effects "working…"; a finished job on
another effect toasts "Options ready for …" and waits in that effect's choice bar.
**Your own agent**: the artist's own harness and model (used for Ask when its address is set; with an
Anthropic key too, a picker next to Ask chooses between them), reached
over HTTP MCP at the address set in Settings (`node agent/hai-fx-agent.mjs --http 8787`, with
`HAI_FX_TOKEN`; or, with a backend named in `.env` (see `.env.example`), `node tools/serve.mjs` starts the
adapter itself and tells the page its address as `HAIFX.info.agent`, so Settings stays empty), speaking the step protocol in `agent/PROTOCOL.md` (start / continue / poll / cancel; the
page runs `preview_option`, `look_closer` and `see_option`, which returns the rendered image). With the
agent picked, "Build it properly" is a careful pass by that agent (`mode: 'build'` on the ask item) instead
of a round. `agent/hai-fx-agent.mjs` is a dependency-free adapter for any OpenAI-compatible API or for the
artist's own harness over HTTP or a command (`agent/README.md`). Ask items record `agent` (who answered). If Ask keeps answering "cannot", that is a gap
in the layer types or ops: fix the gap, not the wording.

## Where the Studio runs and where data lives (two tiers)
- **Local** (`node tools/serve.mjs [--data <folder>] [--port 4790]`): the Studio on http://127.0.0.1:4790/,
  every document a JSON file in the data folder (default `data/`, gitignored; `--data` can point into a
  game project). Tools and coding agents read and write those files and open pages update live (file
  watcher + Server-Sent Events). Ask uses the artist's own agent, or the built-in Anthropic client with
  the server's credentials (`ANTHROPIC_API_KEY` or `ant auth login`; else the page's own key); with no model
  at all, **Ask** sends the notes to the round agent. **Have <agent> build it properly** starts it here too. Listens on
  127.0.0.1 only, with Host/Origin checks.
- **Browser** (`node tools/site.mjs` builds `build/site/` for any static host): documents live in the
  visitor's IndexedDB (tabs stay in sync), Ask uses an API key kept in that browser (the SDK loads from
  cdn.jsdelivr.net, pinned), the page asks for persistent storage and is installable (manifest +
  service worker), and **Settings → Download a backup** / **Restore** move everything as a zip in the
  data-folder layout (`hai-fx-data/...`), which also unzips straight into a local data folder. A gentle
  reminder offers a backup once a week.
- `studio/runtime.js` is the switch: `HAIFX.use('db' | 'assets' | 'downloads' | 'rounds' | 'sample' |
  'mcp')` gives the page the same small API in both tiers. `HAIFX.studio` exposes the page's state for tests.
- Cloud sessions: the **HAI-FX** cloud environment's setup script installs Godot, Defold's bob.jar, Java 25
  and the tool dependencies. Elsewhere `tools/fx.mjs` installs the engines into `.tools/` by itself the
  first time it needs them; the tools' headless Chromium comes from Playwright.

Before authoring or changing effects, `node tools/fx.mjs catalog` prints every layer type and
parameter (defaults, ranges, units) in ~6 KB. After changing the renderer or exporter, run
`node tools/check.mjs` (all templates + every GPU layer live in both engines, ~2 min; `--fast` skips
the engines). It catches regressions that single-effect checks miss.

## Where things live
- **Studio** (the shared editor): `studio/index.html` + `studio/runtime.js`, served with `fxcore.js`,
  `fxgpu.js`, `fxexport.js` (from `core/`), `templates.json`, `manifest.webmanifest`, `sw.js` and
  `icon.svg` (`tools/serve.mjs` maps them; `tools/site.mjs` copies them). Decode images through `<img>`,
  never `fetch()` of `data:` URLs (strict content policies block it). The first,
  hosted version of the Studio is retired; its data was exported to a backup zip on 2026-11-29.
  Open a given effect with `#<effect-id>` (`#<id>?ask=<text>` runs that ask once it loads). The
  **Gallery** (header button with the effect's name; opens by itself with no `#id`) is ONE list of
  effects as animated thumbnails: a **New effect** card (describe it: in-page Ask builds it; or
  start blank), the effects saved in the database (most recently changed first), then the effects that
  ship with the Studio (`templates.json`, built from `fx/*`) not yet edited. There is no separate
  template list: a shipped effect opens like any other (`#<id>`) and becomes saved at its first
  autosave. Every card has **Copy** (a new effect whose v1 is that one as it is now, sprites included)
  and **Delete** (confirm; a shipped effect leaves `effects/<id>` = `{hidden: true}`, and the gallery
  offers to bring those back). Thumbnails are 8-frame strips from `FX.thumbStrip`: shipped effects
  carry theirs in `templates.json`; a saved effect's lives on its index doc (`thumb: {url, n, dur,
  key}`), rendered by the page (the open effect when the gallery opens after edits, others once). The first autosave writes the index doc, so an
  edited effect is always listed. **Groups** (gallery **New group**; any card's **Group**; the Setup panel's Group
  row) are sets of effects that belong together (one game's hits, pickups, explosions): `groups/<gid>` =
  `{kind: 'group', name, direction, colors, createdAt, t}`, membership is `group: <gid>` on the effect's
  index doc (one group per effect; a shipped effect gets an index doc when it joins). The gallery shows each
  group as a section (name, colors, direction, its effects, **New effect** in it), then "Not in a group". A
  new effect in a group starts with the group's colors and the canvas of its newest effect; every Ask on a
  member gets the direction, the colors and an image of the other members (4 frames of each thumbnail);
  the Palette tab offers "Use the group colors" / "Make these the group colors". The open member keeps a
  copy in its items (doc `group`: `{gid, name, direction, colors, members: [{id, name}]}`) so a round's dump
  has it and `round.mjs inspect` prints a GROUP line: keep new versions true to the direction and colors,
  and look at the other members (their items, or the thumbnails on their index docs) when matching. Layout is built for the narrow side panel (side by side, the divider between preview and panel drags or
  takes the arrow keys, 340 px up to the window minus 380, kept in `haifx.panelW`; double-click resets; no gap
  or padding in the UI is under `--gap`, 0.5rem): the
  preview stays pinned while controls scroll, and all five tabs (Edit, Palette, Choices,
  Images, History) fit without scrolling sideways. There is no Notes tab: a note is a pin on the
  preview (click the preview to pin one; pins show near their frame, dots on the timeline mark them),
  and clicking a pin opens it in place with the agent's reply, **Mark resolved**/**Reopen** and **Delete**
  (status `dismissed`). The latest round's `reply.message` shows at the top of History.
  Artist-facing rules (from the artist): American spelling ("color"); every button, select and text/number box has
  one height (`--ctl` in the Studio's CSS; new controls use it, not their own padding); no measurement UI (metrics,
  checks and budgets are for the model: Ask's prompt, rounds, tools); nothing is lost by navigating
  (autosave) and deleting is the way out. Edit tab: a folded **Setup** panel (name, group, **Style** Smooth/Pixel
  with one **Size** row for that style, frames, frame rate, **Plays** once/loops, tiles; Pixel colors and
  Edge cutoff only in Pixel style), then layers. The downloads (**Download for Godot, Defold + other engines**, **Preview video**) sit in the bar under the preview, after **Actual size**. `canvas.dither` has no control (on by
  default; the agent may set it); the seed is the **Reroll** button under the preview (an undoable edit). Style is part of the effect (an edit), not a
  view option; the preview enlarges Smooth effects smoothly and Pixel effects with hard pixel edges, always
  replays, and is either fitted to the space or **Actual size** (one effect pixel per screen pixel). Deleting an effect (in the
  Gallery) removes every item plus the index doc. Each layer row has a drag handle (reorder) and **Show** / **Solo**
  switches (preview only, never saved); blends are named
  for what they do: **glow** (`add`), **paint** (`normal`), **rework** (`replace`). **Undo/redo**
  (header, Ctrl+Z / Ctrl+Shift+Z): every committed edit is a step, 60 kept per visit. **History**:
  Now (edits on top of the version, discard), Recent edits (undo to any step), then every version
  with a four-frame strip, "Go back to this" (undoable) and "Compare with current" (view only:
  `openCompare({viewOnly: true})` has no pick). Compare views have play/pause, frame steps and speed, and play to the last frame of the longest option (a shorter option that plays once shows nothing after its end, as in the game; a looping one wraps). Options open as large as fits the screen without scrolling (**Size** slider, **Fit** to reset; drawn sharp at that size); a frame scrubber sits with the playback controls; **All · A · B…** (or double-click a preview, up/down arrows) shows one option large, beside the reference. When any option has a camera, a shared camera bar turns them all together, and so does dragging a preview (turn, tilt) or scrolling it (zoom; Ctrl+wheel or pinch when the list scrolls): a view only, picking keeps the option's own camera.
- **Studio database**: ONE collection per effect, `effects/<id>/items`, one document per item; on disk
  `<data>/effects/<id>/items/<doc>.json` (index docs `<data>/effects/<id>.json`, groups
  `<data>/groups/<gid>.json`, images `<data>/assets/<assetId>.<ext>`).
  Every item has `kind` and `t` (ISO time, updated on every write). Kinds:
  - `version` (doc `v0001`…): `{version, effect, savedBy, message, savedAt, changes}`. The
    newest is current. Versions are only ever created, never overwritten.
  - `note` (doc `n-…`): pinned note `{text, tags, frame, x, y, size, layer, hits, params,
    baseVersion, unsaved, mode, status: open|addressed|dismissed}` (`dismissed`: the artist deleted it). `hits` is the exact
    per-layer share at that pixel; `unsaved` lists edits not yet saved at the time.
  - `ask` (doc `a-…`): an in-page Ask request, who answered (`agent`), what was picked and which answered Choices it carried (`picks`: proposal doc ids, so each
    Choice rides along with one ask).
  - `proposal` (doc `p0003-…`): a Choice `{title, question, options: [{key, label, effect, facts}],
    status: open|answered|withdrawn, pick: {key, comment, at}}`.
  - `ref` (doc `ref-…`): reference image `{assetId, caption, thumb}`; `thumb` is a 320 px JPEG
    data URL, so references never need separate reads.
  - `draft` (doc `draft`): the artist's working copy `{baseVersion, effect, changes}`, autosaved
    ~0.6 s after each edit and when the page is hidden or left, and opened automatically. It IS what
    the artist sees: `round.mjs` shows it and plans should usually start from `"base": "draft"`.
  - `reply` (doc `r0001`…): the agent's round summary `{message, notes: {noteId: text}, resolve: [noteIds]}`.
    Notes are answered and resolved through replies (creation only: no version pins needed).
  (Older per-type collections from the first studio versions are no longer read.)
- **Repo mirror**: `fx/<id>/effect.json` is a curated **example** that ships with the Studio (and the test
  corpus of `tools/check.mjs`), not a copy of the artist's work: their effects live in the data folder,
  which is gitignored, and stay there. A round writes `fx/` (`"mirror": true`) and an agent commits it only
  when the artist says to make this effect an example, then with the version number in the message. Never
  mirror or commit an effect on your own because a version was approved. A mirrored effect is also the
  template of that id, so run `node tools/templates.mjs` and commit `studio/templates.json` with it.
- **Renderer**: `core/fxcore.js` (CPU layers: glow, ring, sparks/debris, smoke, fire) plus
  `core/fxgpu.js` (GPU layers, WebGL2 GLSL: electric, waveform [audio, sines, ECG, scope,
  elastic/slinky pulse, plucked string], water, clouds, gears, bubbles [rising, wobbling, popping], sprite
  [tint/flash/dissolve], outline [silhouette or contrast edges], shade [lighting from a sprite],
  age [weathering], normals [normal map from a sprite], ripple, reflect and shatter [read everything below; blend `replace`; shatter cuts it into tilting glass shards with crack lines, how a broken mirror or window distorts a background; `fall` drops the shards out of frame, leaving `colorBack`], pathlight
  [path-traced light: 2D scene with soft shadows, emissive pixels and one bounce, or 2.5D relief
  with sun, sky occlusion and a point light]). The same files run
  in the Studio and, through `tools/engine.mjs` (headless Chromium), in every tool.
  GPU layers that don't read below also have **Wrap: around a circle** (`wrap`, `wrapRadius`,
  `wrapWidth`, `wrapTurn`, `wrapSpin`): x runs clockwise from the top, y across the ring (radial
  waveforms, rings of lightning, vortices). **Custom shader** layers (`shader`: `code` = GLSL
  `vec4 fx(vec2 uv)`, sliders `a-d` named by `names`, colors `colorA-C`) are how a new look gets made
  without a new type: Ask writes them, the Studio compiles them (`FXGPU.check`) and asks once more
  with the compiler's errors, and they export like any GPU layer. The catalog prints their rules.
  Verify one with `fx.mjs runtime` before shipping: Godot is stricter than WebGL.
  A custom shader whose code calls `below(uv)` reads the layers under it (heat haze, lenses, warps, frosted
  glass): like the camera there is no switch (`FX.readsBelow(layer)`), its blend becomes `replace` by itself
  (`FX.blendOf`) and Wrap is off. Defold bakes it and everything under it, as for any below-reading layer.
  **Camera** (3D, or any view from an angle): ONE camera per effect, kept on the canvas: Turn (`canvas.camYaw`),
  Tilt (`camPitch`), Spin (`camSpin`, turns over the effect, to hundredths; whole numbers loop exactly), Zoom
  (`camZoom`) and Pan (`camPanX`, `camPanY`), orthographic (45 + 35.264 is isometric, 26.565 is pixel-art 2:1).
  The artist's sliders sit in a bar right under the preview, shown while any layer uses the camera (double-click a
  name to reset it; each change is one undo step). There is no switch: a custom shader layer is a camera layer when
  its code calls the camera (`camOrigin`, `camDir`, `camBasis`, `camProject` or any `u_cam*`; `FX.usesCamera(layer)`).
  Whenever the artist asks for a camera, 3D, a turn/tilt/spin/zoom, isometric or top-down, write the shader against
  the camera and set the values on the canvas (`canvas.camYaw` in a patch; a layer's own `camYaw` in a patch lands
  there too). `normalizeEffect` hands the canvas values to every layer that uses the camera (they are ordinary
  uniforms, so exports and games see them per layer; a game that turns the view sets the same uniform on each
  camera layer) and flat layers ignore them. A saved `camera` param from before is simply dropped. Effects saved
  before this kept the values on the layer: the first camera layer's seed the canvas until the artist moves a slider.
  `fx/iso-block` is the worked example (ray-marched SDFs); a 3D look is a camera on a 3D shape,
  never a squash of a flat picture.
  **Palette cycle** (`cycle`) flows colors through a ramp of palette slots (`c0..c15`, first `count`):
  from a sprite drawn in ramp colors (others stay as drawn), from a still of the layers below frozen
  at `freezeFrame` (brightness picks the ramp position; those layers are replaced and export as ONE
  image), or from bands, waves, rings or noise. `speed` snaps so loops close, `smooth` 0 = hard pixel
  steps. The Studio has a ramp strip and "Build ramp" (two colors, optional "and back").
  Every layer also has an **Area** (`areaTop/Bottom/Left/Right`, `areaSoft`, in u): sky above a
  waterline, a bar, a window. `gradient` (linear/radial, three colors, opacity ramp) makes skies, depth
  and vignettes. A color param naming a missing palette entry gets a default entry (never magenta).
  Canvas flags `loop` and `tile` make GPU layers loop and tile exactly; `summary.loopJump` and
  `summary.tileSeam` measure it (≈1 is seamless). New layer types: add to `fxgpu.js` TYPES (params +
  `vec4 fx(vec2 uv)` returning premultiplied color), then `node tools/templates.mjs`.
- **Runtime export**: `core/fxexport.js` (shared by the Studio's "Download for Godot + Defold" and
  `node tools/fx.mjs runtime`). GPU layers become live shaders (Godot `.gdshader` on Sprite2D, Defold
  `.fp` + `.material` on sprites), CPU layers baked sheets, one script drives time for all.
- **Effects and templates**: the Studio lists `effects/<id>` index docs and starts new effects from
  `studio/templates.json` (built from `fx/*/effect.json` and `fx/_sprites/*.png` by
  `node tools/templates.mjs`, which also renders every template with checks into `build/templates.png`).
- **Pixel mode colors** (`canvas.pixelColors`, Setup panel "Pixel colors"): `drawn` (default) locks to the
  named palette + hex colors set on layers + the colors drawn in the effect's sprites (all of them, or a
  median-cut 32 for HD sprites); `palette` = named palette only; `free` = no lock. Matching is perceptual
  (OKLab, hue weighted), and with `dither` on (default; no Studio control), tones between two colors (a flash fading, light falloff)
  become an ordered dither of the pair. Layer types whose colors are data (`dataColors`: normals) are
  never locked. Before v17 the lock used only the named palette, so sprites changed color in Pixel mode.
- **Sprites**: items of kind `source` `{sid, name, data: PNG data URL ≤256 px, cols?, rows?, frames?}`
  in the effect's items; layers reference them by `sid`. A sprite with cols/rows is an animated
  sheet whose cell advances with the effect frame. Repo sprites live in `fx/_sprites/`, sheets
  named `name@<cols>x<rows>[f<frames>].png`. Tools get sprites from the same dump.
- **Exports** (`core/fxexport.js`, Studio download and `fx.mjs runtime`): `godot/`, `defold/` and
  `generic/` (one sheet per blend pass + TexturePacker hash JSON + Aseprite JSON + README with draw
  order and blend modes, for any other engine). `fx.mjs render` also writes a GIF preview.
- **Budgets**: `summary.bakedKB` (uncompressed RGBA as flipbooks), `summary.liveKB` (images the live
  export ships: baked CPU passes plus frozen stills) and `summary.shaderCost` (rough lookups per pixel
  for live shaders; each GPU type has a `cost(params)`; layers frozen into a cycle cost nothing).

## A round in ~5 tool calls
1. **Find the data**: the local Studio's data folder (`data/` unless `serve.mjs --data` or `HAI_FX_DATA`
   says otherwise), or an unpacked Backup zip (`hai-fx-data/`) the artist sent.
2. **Inspect**: `node tools/round.mjs inspect data --effect <id>` (a shipped effect with no saved version yet is
   v0, its template) prints a digest (what changed since
   the agent's last round, picks, asks, every open note with its layer hits, per-layer metrics,
   reference match) and writes `build/round/inspect.png`: frames, before/after, each layer alone,
   each note on the exact frame the artist saw with its pin, references, curves.
3. **Look**: Read `build/round/inspect.png` (one image).
4. **Run a plan**: `node tools/round.mjs run data - --effect <id> <<'EOF' {plan} EOF`. One plan can
   hold hand-made candidates (patches, added/removed layers) and searches (hundreds of
   variants on worker threads, scored against targets from notes and the reference match),
   render `build/round/run.png`, verify a candidate in both engines, write `fx/<id>/effect.json` only if asked
   (`"mirror": true`, see Repo mirror), and write the documents (version, proposal, reply: all creations) straight
   into a live data folder (it has a `.hai-fx-data` marker; the open Studio shows them at once), else
   to `build/round/writes/` (zip them back in the backup layout for a browser-tier artist).
   Plan format: top of `tools/round.mjs`. Read `run.png`; repeat this step only if the result is wrong.
5. **Close**: the reply item is the answer. Commit code changes you made (renderer, tools, Studio); mirror
   the effect to `fx/` and commit it only if the artist asked for it to become an example.

Notes become `targets` (e.g. "smoke dies too fast" → `{"layer":"smoke","metric":"fadeFrame",
"op":">=","value":20}`); a reference becomes `match`. Without references, targets plus a small
penalty for moving away from the current values keep searches close to what the artist has.

## Proposals (Choices)
- Early: 3-4 options that differ a lot (mood, timing, shape). Later: 4-6 options that differ in
  ONE dimension, so a pick is unambiguous.
- Always include the current state as one option when it's a real contender.
- Read `pick.comment` closely; "none of these" with a reason is the most useful answer.

## Commands
```
node tools/fx.mjs render  fx/explosion/effect.json [--mode pixel] [--out exports/explosion]
node tools/fx.mjs metrics fx/explosion/effect.json
node tools/fx.mjs verify  fx/explosion/effect.json [--mode pixel] [--engines godot,defold]
node tools/fx.mjs runtime fx/water/effect.json [--engines godot,defold] [--verify no]   # live shaders + engine check
node tools/fx.mjs catalog        # every layer type + params, compact
node tools/check.mjs [--fast]     # self-check: templates + all GPU layers live in Godot and Defold
node tools/templates.mjs [--only water,gears] [--thumbs]   # rebuild studio/templates.json + one review image; thumbnails redraw only for changed templates, --thumbs for all (after changing the renderer or FX.thumbStrip)
node tools/serve.mjs [--data data] [--port 4790] [--round-agent codex]  # the Studio locally, data as files (Ask + rounds from here)
node tools/site.mjs [--out build/site]            # the Studio as a static site (data in each browser)
bash tools/setup.sh        # installs Godot, Defold's bob.jar, Java 25 and libs in a fresh container
```
`render` writes per-blend-pass sprite sheets, atlas JSON, metrics, a review sheet, and
drop-in Godot (`.tres` SpriteFrames + `.tscn` + `.gd`) and Defold (`.tilesource` + `.go`) files.
`verify` runs those files inside real headless Godot and Defold builds and compares every frame
with the preview: `contentError` (mean abs error, 0-255) and `timingSlips`.

## Engine facts we've confirmed (see engine_tests/FINDINGS.md)
- Godot 4.7 Compatibility renderer under Xvfb: pixel-exact vs preview (max error 2/255), no
  timing slips. GPUParticles2D with `use_fixed_seed` is deterministic.
- Defold 1.14.1 (needs Java 25): image content exact (max error 2/255), but its flipbook clock
  drifts by one frame for a few frames at 30 fps (frame shown twice, later one skipped).
- Defold `.particlefx`: omitted life curves default to **0**, so write every curve explicitly.
- Defold particles can't be seeded: compare metrics, not pixels, for runtime particles.
- Live shaders match the preview in both engines (mean error < 1/255) for every GPU layer type.
  Rules that made that true; keep them for new layer types:
  - Hash with integers (`h21` in fxgpu LIB). Float hashes like fract(sin(..)) drift between compilers.
  - Declare `precision highp int;` beside `precision highp float;` (fxgpu fragment source, Defold `.fp`). An `int` defaults to
    mediump, which AMD/Mesa runs as 16 bits: shifts by 16+ and `float(uint)` break, `h21` returns garbage and every noise layer
    (water, clouds, custom shaders) renders flat. SwiftShader never shows it, so headless checks pass: test on a real GPU
    (`--use-gl=angle --use-angle=gl` in Chromium) when a layer looks wrong only in the artist's browser.
  - Wrap noise cells with `wrapc`, never `mod`: mod at exact multiples differs between drivers.
  - Float literals in vector constructors (`vec2(1.0, 0.0)`) and `mat2(vec2, vec2)`: Godot is strict.
  - Read the layers below only through the `b_below` sampler (custom shaders: `below(uv)`); export renames it.
  - Defold: sprite textures have v = 0 at the bottom (export flips), and every material sampler must be
    used by the shader or bindings shift (export keeps `texture_sampler` alive via `fx_frame.w`).
  - Godot: below-reading layers sample a transparent SubViewport holding the layers under them; additive
    shaders write rgb/sqrt(m), alpha sqrt(m) so light accumulates as coverage like the preview.
  - Defold has no screen texture without a custom render script: below-reading layers (and everything
    under them) are baked there.
- Mixed blend modes are exported as separate passes (contiguous layers with the same blend),
  drawn in order; additive passes use Add blending. Pixel mode is one palette-locked alpha pass.

## Seams
`FX.findSeams(frames, size)` finds hard lines that stay put while the effect moves (rows/columns whose
brightness jump, averaged over frames and counted only between pixels that both move, is well above
the rows around them); four or more parallel lines are flagged `pattern` (streaks, bands). The
Studio has no seam view (measurements are not artist UI); in-page Ask gets the report (with the layer and sprite row that draws each), seams in every preview, a
`look_closer` tool for exact pixels, and the artist's open notes; `round.mjs inspect` prints SEAM lines.
A seam drawn by a sprite at a fixed place is in the sprite's pixels: fix the sprite, not the settings.

## Measurements
`FX.measure(effect)` per frame: brightness (energy), coverage, 90% radius (units, 1 = frame
edge), overdraw, stray pixels (pixel mode). Summary: peak frame, fade frame, max radius, max
coverage, max overdraw. `effect.checks` turn these into pass/fail tests shown in the Studio.
Turn the artist's notes into checks where they're measurable ("dies too fast" -> fadeFrame >= N).
The Studio no longer shows measurements or checks; they feed Ask's prompt and rounds.
