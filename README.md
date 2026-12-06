# HAI-FX

HAI-FX is a tool to make 2D visual effects for games: explosions, hits, pickups, magic, lightning,
water, fire and light. You make each effect from layers in an editor that operates in a web browser.
An AI model helps you: it changes the effect, measures the result and gives you options to compare.
You select the model. HAI-FX does not need a specific model or a specific company:

- **Ask** (quick changes in the editor) uses any chat model with tool calls, for example a model in
  Ollama or LM Studio, a model on OpenRouter, or a model from OpenAI, Google or Anthropic.
- **Rounds** (larger changes) use a coding agent on your computer, for example Codex, Gemini CLI,
  opencode or Claude Code, or a different agent that you start with a command.
- The instructions for agents are in [AGENTS.md](AGENTS.md).

HAI-FX exports each effect to Godot 4 and Defold. For other game engines, it exports sprite sheets
with TexturePacker and Aseprite JSON files.

- [1. What HAI-FX is and what it can do](#1-what-hai-fx-is-and-what-it-can-do)
- [2. How to install and start HAI-FX](#2-how-to-install-and-start-hai-fx)

## 1. What HAI-FX is and what it can do

### 1.1 The Studio

The Studio is the editor. The preview is on the left. The layers and their settings are on the right.

![The Studio with the Lake effect. The Bubbles layer is selected, thus the preview shows the bubbles at full brightness and the other layers darker.](docs/images/editor.png)

An effect is a stack of layers. Each layer has a type (for example Smoke, Fire or Sprite), sliders
for its parameters, and a blend:

- **Glow** adds its light to the layers below it. Use it for fire, sparks, flashes and magic.
- **Paint** covers the layers below it. Use it for smoke, debris and solid shapes.
- **Rework** changes the layers below it. For example, it bends them (ripple), mirrors them
  (reflection) or lights them (path-traced light).

In the Studio, you can do these tasks:

- Select a layer. The preview then shows the pixels of this layer at full brightness and makes the other pixels darker.
- Play the effect, or move one frame at a time. Change the speed and the background.
- Click **Reroll** to keep all settings but change the random values. Then particles, smoke and
  noise go to different positions.
- In the **Setup** panel, set the size, the number of frames, the frame rate, **Plays** (once or
  in a loop) and **Tiles seamlessly**.
- Set the **Style**: **Smooth** (high resolution) or **Pixel** (pixel art, with the colors limited
  to the palette of the effect).
- Undo and redo each change (**Ctrl+Z** and **Ctrl+Shift+Z**). The Studio saves each change
  automatically, approximately 0.6 seconds after you make it.
- Click **Save version** to make a new version (v1, v2 and so on). You do not write a name or a message.
- In **History**, see each version, its changes and four of its frames. Click **Go back to this** to
  use an old version again, or **Compare with current** to see it next to your current effect.

![Compare with current: version 1 of the explosion in Smooth style (left) and the current effect in Pixel style (right). The two play at the same frame.](docs/images/compare.png)

### 1.2 Notes, Ask, rounds and Choices

**Notes.** Click the preview to put a note on that frame and that pixel. Write what is wrong. The
note records the layers that draw that pixel and the percentage of each layer, for example "Smoke
53%, Fire plumes 47%". The AI model reads the note and replies on it. To read a note again, click
its pin.

![A note on frame 18 of the explosion: "The smoke is gone before the fire ends." Below the note is the reply of the agent. Above the preview are the summary of the round and a question with four options.](docs/images/reply.png)

**Ask.** Write a change in the Ask box, for example "make the smoke rise". The model that you
selected for Ask (step 2.5) gives three options. Before it replies, it renders each option and examines the frames. The Studio then shows
the options next to the current effect. Select an option to use it (you can undo this), or select
**None of these** and write why.

**Rounds.** A round is for a larger change. Click **Have** *agent* **build it properly** below the
options of an Ask. The local
server then starts your coding agent in this repository (step 2.3). Notes need no separate hand-off:
every Ask carries your open notes, so pressing **Ask** with nothing typed works on them. The agent
reads all notes, Ask
requests and answers. Then it makes a new version or a set of Choices, and it writes a reply on each
note. The Studio shows the name of the agent on each item that the agent writes. The round shown in
these images made the Choices below.

**Choices.** A Choice is a question with two to six options. All options play next to each other, at
the same frame. Select one option and write why, or select **None of these**.

![Choices from a round. A is the current effect. B, C and D keep the smoke after the fire: B for 0.4 seconds, C also makes it rise, D makes it darker and wider. At frame 27, effect A has ended.](docs/images/choices.png)

### 1.3 The Gallery and groups

The Gallery shows all your effects as animated thumbnails. It also shows the 22 example effects that
come with HAI-FX. You can open, copy and delete each effect.

To make a new effect, click **New effect**. Then write a description and click **Build it** (the
model for Ask makes the first version), or click **Start blank**.

A group is a set of effects for one game, for example all its hits. A group has a name, a written
direction (for example "chunky, warm, short") and a set of colors. A new effect in a group starts
with the colors of the group. When you ask the AI model for a change, it gets the direction, the
colors and images of the other effects in the group.

![The Gallery. Each card is an effect with an animated thumbnail. The Explosion card is selected.](docs/images/gallery.png)

### 1.4 Layer types

| Kind | Layer types |
| --- | --- |
| Particles and shapes | glow, ring, sparks, debris, smoke, fire |
| Shaders that draw | electric (lightning), waveform, water, clouds, gears, bubbles, gradient |
| Sprites | sprite (tint, flash, dissolve), outline, shade (light from a sprite), age (wear), normals (normal map) |
| Changes to the layers below | ripple, reflect, shatter (cracked glass or mirror), path-traced light, palette cycle, custom shaders |
| A new look | custom shader: GLSL code that you or the AI model write, with up to four sliders and three colors |

Each layer type has parameters with a default value and limits. To show all of them, use this
command: `node tools/fx.mjs catalog`.

### 1.5 Export to game engines

In the Studio, click **Download for Godot, Defold + other engines** (in the bar under the preview).
You receive a zip file with three folders:

- `godot/`: a scene for Godot 4. GPU layers are live shaders (`.gdshader` on a Sprite2D). The other
  layers are sprite sheets. One script plays all the layers at the same time.
- `defold/`: the same effect for Defold, with shaders (`.fp` and `.material`) and sprite sheets.
- `generic/`: one sprite sheet for each blend pass, TexturePacker and Aseprite JSON files, and a
  README with the draw order and the blend mode of each pass.

The verify command opens the exported files in Godot and in Defold, without a display. It records
each frame and compares it with the Studio preview.

![The explosion at six frames: the Studio preview, the Godot 4.7 capture and the Defold 1.14 capture. The mean difference is 0.12 (Godot) and 0.17 (Defold) out of 255 for each color channel.](docs/images/engines.png)

### 1.6 Where HAI-FX keeps your data

You can use HAI-FX in two ways:

| | On your computer | As a website |
| --- | --- | --- |
| Command to start | `node tools/serve.mjs` | `node tools/site.mjs`, then put the files on a web server |
| Where your effects are | JSON files in a folder: `data/` in this repository, or a folder that you set with `--data` | The storage of each visitor's web browser |
| Ask | Your own agent (any model), or an Anthropic API key on the server or in **Settings** | Your own agent (any model), or an Anthropic API key in **Settings** |
| Rounds | The server starts your coding agent | You give the work to your coding agent yourself |
| Backup | Copy the data folder (for example, put it in Git) | **Settings** > **Download a backup** (a zip file) |

The backup zip file has the same layout as the data folder. Thus you can move your work from the
website to your computer: extract the zip file and start the server with `--data` on that folder.

## 2. How to install and start HAI-FX

### 2.1 Requirements

- Git.
- Node.js 22 or a later version.
- For Ask: a chat model with tool calls (step 2.5). Models that read images give better results.
- For rounds: a coding agent with a command-line mode, for example `codex`, `gemini`, `opencode` or
  `claude`.
- For the command-line tools: Playwright with Chromium (step 2.6).
- For the verify command: Godot 4.7, Defold `bob.jar` 1.14.1 and Java 25. A script installs these
  items on Linux (Debian or Ubuntu).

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

1. Start the Studio:

   ```bash
   node tools/serve.mjs
   ```

2. Your web browser opens the Studio at http://127.0.0.1:4790/. If the browser does not open, go
   to that address.

3. To use Ask, connect a model (step 2.5).

4. To stop the Studio, push **Ctrl+C** in the terminal.

The terminal shows which coding agent the server uses for rounds. If you do not set one, the server
uses the first of these commands that it finds: `claude`, `codex`, `gemini`, `opencode`. To select
the agent, use `--round-agent`:

```bash
node tools/serve.mjs --round-agent codex
```

To use a different agent, write its full command. The server replaces `{prompt}` with the
instructions for the round and `{data}` with the data folder. If the command does not contain
`{prompt}`, the agent receives the instructions on its standard input.

```bash
node tools/serve.mjs --round-agent "my-agent run --yes {prompt}"
```

Each preset lets the agent edit files in this repository and in the data folder without a
question, because nobody is there to answer. Before you use a preset, make sure that you accept
this:

| `--round-agent` | Command that the server starts |
| --- | --- |
| `claude` | `claude -p {prompt} --add-dir {data} --permission-mode acceptEdits --allowedTools ...` (only the HAI-FX tools and some `git` commands) |
| `codex` | `codex exec --sandbox workspace-write --add-dir {data} {prompt}` |
| `gemini` | `gemini --approval-mode yolo --include-directories {data} -p {prompt}` (all tools, without questions) |
| `opencode` | `opencode run --auto {prompt}` (all permissions that are not denied, without questions) |

The server keeps your effects in the folder `data/` of this repository. Git ignores this folder. To
keep your effects in a different folder, for example in your game project, start the server with
`--data`. If the folder does not exist, the server makes it.

```bash
node tools/serve.mjs --data ../my-game/fx-data
```

These are all the options of `tools/serve.mjs`:

| Option | Function |
| --- | --- |
| `--data <folder>` | Keeps your effects in this folder. The default is `data/` in this repository. |
| `--port <number>` | Uses this port. The default is 4790. |
| `--no-open` | Does not open the web browser. |
| `--round-agent <name or command>` | Selects the coding agent for rounds (refer to the table above). `off` disables rounds. |
| `--agent-port <number>` | Port for your own agent (step 2.5). The default is 8787. `off` does not start it. |

> **CAUTION:** Do not make the Studio server available on a network. The server can start a coding
> agent in this repository. It accepts connections only from your computer (127.0.0.1).

### 2.4 Put the Studio on a website

1. Make the website files in the folder `build/site/`:

   ```bash
   node tools/site.mjs
   ```

2. Copy the folder `build/site/` to a static web host, for example GitHub Pages or Netlify.

3. Optional: to examine the website on your computer before you copy it, start a local web server:

   ```bash
   python3 -m http.server 8080 --directory build/site
   ```

4. Go to http://127.0.0.1:8080/.

> **NOTE:** Each visitor's effects stay in the storage of that visitor's web browser. A web browser
> can delete this storage, for example when the visitor clears the site data. Tell visitors to make
> backups (**Settings** > **Download a backup**). The Studio shows a reminder one time each week.

### 2.5 Connect a model for Ask

Ask can use any model through the adapter `agent/hai-fx-agent.mjs`. The adapter connects any API that
is compatible with the OpenAI chat API (for example Ollama, LM Studio, vLLM, llama.cpp or OpenRouter),
or your own agent through HTTP or a command.

1. Copy `.env.example` to `.env` and write your model. The file is at the top of the repository, and
   Git ignores it. This example uses a model that Ollama serves on your computer:

   ```
   HAI_FX_BASE_URL=http://localhost:11434/v1
   HAI_FX_MODEL=<your-model>
   ```

2. Start the Studio again:

   ```bash
   node tools/serve.mjs
   ```

The server starts your agent by itself and tells the web page its address, so Ask uses your model. The
server makes a new token each time it starts, and the adapter listens only on your computer. Variables
that you set in the shell win over the file, for example
`HAI_FX_MODEL=<another-model> node tools/serve.mjs`.

To use an agent that you start yourself instead, run `node agent/hai-fx-agent.mjs --http 8787` and
write its address `http://127.0.0.1:8787/mcp/<token>` in **Settings** > **Your own agent**. The
address there wins over the one from `.env`. For other backends and for your own harness, refer to
[agent/README.md](agent/README.md).

The Studio also has a built-in client for the Anthropic API. To use it, set `ANTHROPIC_API_KEY`
before you start the server (the web page does not receive the key), or write a key in **Settings** >
**Ask: Anthropic API**. If you set your own agent and an Anthropic key, a picker next to the **Ask**
button selects one of the two.

### 2.6 Use the command-line tools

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
   `apt-get`, thus you must have root access. If the engines are not installed, the verify command
   also starts this script.

   ```bash
   bash tools/setup.sh
   ```

These are the commands:

| Command | Function |
| --- | --- |
| `node tools/fx.mjs render fx/explosion/effect.json` | Makes sprite sheets, Godot and Defold files, a GIF and a review image in `build/explosion/`. |
| `node tools/fx.mjs verify fx/explosion/effect.json` | Opens the exported files in Godot and Defold, and compares each frame with the preview. |
| `node tools/fx.mjs runtime fx/water/effect.json` | Exports the live shaders, then examines them in Godot and Defold. |
| `node tools/fx.mjs metrics fx/explosion/effect.json` | Measures each frame: brightness, coverage, radius. |
| `node tools/fx.mjs catalog` | Shows each layer type and its parameters. |
| `node tools/check.mjs --fast` | Renders and examines all 22 example effects. Without `--fast`, it also examines each shader in Godot and Defold (approximately 2 minutes). |
| `node tools/round.mjs inspect data --effect explosion` | Shows the notes, Ask requests and changes of one effect, and writes a review image. The coding agent uses it at the start of a round. |

### 2.7 More information

- [AGENTS.md](AGENTS.md): the instructions for coding agents: the procedure for rounds, and the
  layout of the data folder. `CLAUDE.md` and `GEMINI.md` only import this file.
- [agent/README.md](agent/README.md): how to connect your own agent.
- [engine_tests/FINDINGS.md](engine_tests/FINDINGS.md): the results of the tests in Godot and Defold.
- [ROADMAP.md](ROADMAP.md): the work for the future.
