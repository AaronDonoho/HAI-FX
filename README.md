# HAI-FX

Layered game effects for Godot and Defold, built collaboratively between a human and Claude.

- `core/fxcore.js`: deterministic effect renderer (glow, ring, sparks, smoke; smooth or pixel art)
- `studio/`: the Studio, a shared web editor with sliders, palettes, pinned notes,
  side-by-side variant picks and version history
- `fx/<effect>/effect.json`: effect documents (the source of truth for each effect)
- `tools/fx.mjs`: render sprite sheets, write Godot/Defold files, measure, and verify inside
  real headless engine builds
- `engine_tests/`: the original headless-engine experiments and findings

## Run the Studio

On your computer, with your work saved as files (Ask and rounds go through Claude here):

```bash
cd tools && npm install && cd .. && node tools/serve.mjs
```

It opens http://127.0.0.1:4790/ and keeps everything in `data/` (`--data <folder>` to put it elsewhere,
for example inside your game project). Ask Claude uses `ANTHROPIC_API_KEY` (or `ant auth login`);
"Send to Claude" runs a round with the Claude Code CLI.

As a website, with each visitor's work saved in their own browser: `node tools/site.mjs` writes
`build/site/`, ready for any static host. Ask there uses an API key the visitor enters in Settings, and
Settings → Download a backup / Restore moves everything as one zip (it also unzips as a `data/` folder).

See `CLAUDE.md` for the working agreement and data layout, and `ROADMAP.md` for what comes next.
