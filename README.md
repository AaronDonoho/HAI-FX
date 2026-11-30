# HAI-FX

HAI-FX is a tool to make 2D visual effects for games. Examples are explosions, hits, pickups,
magic, lightning, water and light. An artist and Claude make each effect together. HAI-FX exports
each effect to Godot, Defold and other game engines.

- [1. What HAI-FX is and what it can do](#1-what-hai-fx-is-and-what-it-can-do)
- [2. How to install and start HAI-FX](#2-how-to-install-and-start-hai-fx)

## 1. What HAI-FX is and what it can do

### 1.1 The Studio

The Studio is the editor for effects. It operates in a web browser.

![The Studio. The preview is on the left. The layers of the effect are on the right. The Bubbles layer is selected, and the preview shows the pixels that it draws.](docs/images/editor.png)

An effect is a stack of layers. Each layer is one part of the effect, for example smoke, fire,
sparks or a sprite. In the Studio, you can do these tasks:

- Add, remove and move layers.
- Change each layer with sliders and colors. The preview shows each change immediately.
- Select a layer to see the pixels that it draws.
- Select the style of the effect: **Smooth** (high resolution) or **Pixel** (pixel art with a
  limited palette).
- Undo and redo each change. The Studio saves your work automatically.
- Click **Save** to make a new version. **History** shows each version and the changes in it.
- Compare an old version with the current effect. The two effects play side by side.

![Compare: version 1 (Smooth style) on the left, and the same effect in Pixel style on the right.](docs/images/compare.png)

### 1.2 Work with Claude

The artist decides how the effect must look. Claude makes, measures and explains the changes.
Each message refers to a specific item: a layer, a parameter, a frame, a pixel or a version.

- **Notes.** Click the preview to pin a note on a frame and a pixel. Write what is wrong. The note
  records the frame, the position and the layers that draw that pixel. Claude reads each note.
- **Ask Claude.** Write a change in the Ask box. Claude gives three options. Before Claude replies,
  it renders and examines each option. You compare the options with the current effect. Then you
  select one option or none.
- **Rounds.** For larger changes, click **Build it properly** or **Send to Claude**. Claude Code
  reads your notes, your requests and your answers. Then it makes a new version and replies to
  each note. When Claude is not sure, it gives **Choices**: a set of options for you to compare.
- **Your own agent.** You can use a different model or agent through MCP. Refer to
  [agent/README.md](agent/README.md).

![A note on frame 21. The note shows the layers that draw that pixel: Smoke 53% and Fire plumes 47%.](docs/images/note.png)

### 1.3 The Gallery and groups

The Gallery shows all your effects as animated thumbnails. HAI-FX has 22 example effects. You can
open, copy or delete each effect. To start a new effect, write a description, or start with an
empty effect.

A group is a set of effects that go together, for example all the hit effects of one game. The
effects in a group use the same colors and the same art direction.

![The Gallery. Each card is an effect, and each thumbnail is animated.](docs/images/gallery.png)

### 1.4 Layer types

| Kind | Layer types |
| --- | --- |
| Particles and shapes | glow, ring, sparks, debris, smoke, fire |
| Shaders (GPU) | electric, waveform, water, clouds, gears, bubbles, gradient |
| Sprites | sprite (tint, flash, dissolve), outline, shade, age, normals |
| Changes to the layers below | ripple, reflect, path-traced light, palette cycle |
| Your own look | custom shader (GLSL) |

Each layer type has parameters with default values and limits. To see all of them, use the
command `node tools/fx.mjs catalog`.

### 1.5 Export to game engines

In the Studio, open the **Effect** panel and click **Download for Godot, Defold + other engines**.
The download has these items:

- **Godot 4 and Defold.** GPU layers become live shaders. The other layers become sprite sheets.
  One script controls the time for all layers.
- **Other engines.** Sprite sheets with TexturePacker and Aseprite JSON files. A README file gives
  the draw order and the blend modes.

The command-line tools can also render, measure and verify effects. The verify command opens the
exported files in Godot and Defold without a display. Then it compares each frame with the
preview.

### 1.6 Where HAI-FX keeps your data

You can use HAI-FX in two ways:

| | On your computer | As a website |
| --- | --- | --- |
| Start | `node tools/serve.mjs` | `node tools/site.mjs`, then put the files on a web server |
| Your data | JSON files in a folder (`data/` is the default) | The storage of your web browser |
| Ask Claude | Your Anthropic API key, or `ant auth login` | An API key that you write in **Settings** |
| Rounds | **Send to Claude** starts Claude Code | Tell Claude Code yourself |
| Backup | The data folder (for example, with Git) | **Settings** > **Download a backup** |

A backup is a zip file. It has the same layout as the data folder. Thus you can move your work
from the website to your computer, and from your computer to the website.

## 2. How to install and start HAI-FX

### 2.1 Requirements

- Git.
- Node.js 22 or a later version.
- For **Ask Claude**: an Anthropic API key, or a login with `ant auth login`.
- For rounds: Claude Code (the `claude` command).
- For the command-line tools: Playwright with Chromium.
- For the verify command: Godot 4.7, Defold `bob.jar` 1.14.1 and Java 25. The setup script
  installs these items on Linux (Debian or Ubuntu).

### 2.2 Install HAI-FX

1. Clone the repository:

   ```bash
   git clone https://github.com/AaronDonoho/HAI-FX.git
   ```

2. Go to the `tools` folder:

   ```bash
   cd HAI-FX/tools
   ```

3. Install the packages:

   ```bash
   npm install
   ```

4. Go back to the main folder:

   ```bash
   cd ..
   ```

### 2.3 Start the Studio on your computer

1. Optional: to use **Ask Claude**, set your API key:

   ```bash
   export ANTHROPIC_API_KEY=<your-key>
   ```

2. Start the Studio:

   ```bash
   node tools/serve.mjs
   ```

3. Your web browser opens the Studio at http://127.0.0.1:4790/. If the browser does not open, go
   to that address.

4. To stop the Studio, push **Ctrl+C** in the terminal.

These options change how the Studio starts:

| Option | Function |
| --- | --- |
| `--data <folder>` | Keeps your data in a different folder, for example in your game project. |
| `--port <number>` | Uses a different port. The default port is 4790. |
| `--no-open` | Does not open the web browser. |

> **CAUTION:** Do not make the Studio server available on a network. The server can start Claude
> Code in this repository. It accepts connections only from your computer (127.0.0.1).

### 2.4 Put the Studio on a website

1. Make the website files:

   ```bash
   node tools/site.mjs
   ```

2. Copy the folder `build/site/` to a static web host, for example GitHub Pages or Netlify.

3. Optional: to examine the website on your computer, start a local web server:

   ```bash
   python3 -m http.server 8080 --directory build/site
   ```

4. Go to http://127.0.0.1:8080/.

> **NOTE:** Each visitor's work stays in the storage of that visitor's web browser. A web browser
> can delete this storage. Tell visitors to make backups (**Settings** > **Download a backup**).
> The Studio shows a reminder one time each week.

### 2.5 Use the command-line tools

1. Go to the `tools` folder:

   ```bash
   cd tools
   ```

2. Install Playwright:

   ```bash
   npm install --no-save playwright
   ```

3. Install the Chromium browser for Playwright:

   ```bash
   npx playwright install chromium
   ```

4. Go back to the main folder:

   ```bash
   cd ..
   ```

> **NOTE:** The command `npm install` removes Playwright again. If you use `npm install`, do
> steps 1 to 4 again.

5. Optional, Linux only: install Godot, Defold and Java for the verify command. The script uses
   `apt-get`, thus it is necessary to have root access. The verify command also starts this
   script automatically when the engines are not installed.

   ```bash
   bash tools/setup.sh
   ```

These are the commands:

| Command | Function |
| --- | --- |
| `node tools/fx.mjs render fx/explosion/effect.json` | Makes sprite sheets, Godot and Defold files, and a review image. |
| `node tools/fx.mjs verify fx/explosion/effect.json` | Opens the exported files in Godot and Defold, and compares each frame with the preview. |
| `node tools/fx.mjs runtime fx/water/effect.json` | Exports live shaders, and examines them in Godot and Defold. |
| `node tools/fx.mjs metrics fx/explosion/effect.json` | Measures each frame: brightness, size, coverage. |
| `node tools/fx.mjs catalog` | Shows each layer type and its parameters. |
| `node tools/check.mjs --fast` | Examines all example effects. Without `--fast`, it also examines each shader in Godot and Defold (approximately 2 minutes). |
| `node tools/round.mjs inspect data --effect <id>` | Shows the notes, requests and changes for one effect (for a round). |

### 2.6 More information

- [CLAUDE.md](CLAUDE.md): how the artist and Claude work together, and the layout of the data.
- [agent/README.md](agent/README.md): how to use your own model or agent.
- [engine_tests/FINDINGS.md](engine_tests/FINDINGS.md): the results of the tests in Godot and
  Defold.
- [ROADMAP.md](ROADMAP.md): the work for the future.
