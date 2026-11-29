# HAI-FX agent protocol (v1)

The Studio's **Ask** box can be answered by Claude in the page, or by **your own agent**: any harness
and model you run. The page reaches your agent through an MCP server with one tool, `fx_agent`, and drives
it step by step. The page's tools (`preview_option`, `look_closer`, `see_option`) run in the page, on the
effect as the artist sees it, so your agent gets the same powers Claude has without access to the
database or the renderer.

The Studio looks for the server in this order:

1. `host:hai-fx-agent`: a local MCP server named `hai-fx-agent` in the Claude desktop app (the page must
   be open there).
2. `HAI-FX Agent`: a claude.ai connector with exactly that name (works in any Claude app).

## The tool

`fx_agent(input) -> output`, both plain JSON. A step must answer within ~20 s: when the model needs
longer, return `{"status": "pending"}` and the page polls.

### Input

| `op` | Fields | Meaning |
|---|---|---|
| `start` | `job`, `kind`, `effect`, `prompt`, `answer`, `images`, `tools` | New conversation. `prompt` is the full instruction (effect, layer catalog, the ask, output format). `images`: `[{mediaType, data}]` (base64). `tools`: `[{name, description, inputSchema}]` the agent may call. `kind`: `ask` (quick, three options) or `build` (careful pass: take more steps). `answer`: `json`. |
| `continue` | `job`, `results`, `state?` | Results of the tool calls you asked for: `[{id, output, images?}]`; `output` is a JSON string, `images` like above (from `see_option`). |
| `poll` | `job`, `state?` | Still waiting on a `pending` step. |
| `cancel` | `job` | The artist stopped the ask. Drop the job. |

`job` is unique per model conversation (an ask can run several: the answer, a shader repair, a second
look at the rendered options). Several jobs run at once (the artist can work on several effects).

### Output

| `status` | Fields | Meaning |
|---|---|---|
| `tools` | `calls: [{id, name, input}]` | Run these page tools, then `continue`. |
| `pending` | | Not done yet: `poll` again. |
| `done` | `answer` | The final answer: the JSON object the prompt asks for (a string holding it is fine). |
| `error` | `message` | Shown to the artist. |

Any output may also carry `agent: {name}` (shown in the Studio's picker, e.g. your model's name) and
`state` (any JSON; the page sends it back on the next `continue` / `poll`, so a stateless harness can keep
its conversation there instead of in memory).

### The answer

```json
{"understood": "one sentence", "cannot": "",
 "options": [{"label": "…", "patch": {"layerId.param": 1.2, "palette.slot": "#rrggbb"},
              "add": [{"type": "sparks", "id": "embers", "params": {}, "position": "top"}],
              "remove": ["layerId"], "move": [{"id": "layerId", "position": "bottom"}]}]}
```

The prompt spells this out with the layer catalog; the page applies, checks and renders every option the
same way whoever answered.

## Ready-made adapter

`agent/hai-fx-agent.mjs` implements this server (Node 18+, no dependencies) in front of:

- any OpenAI-compatible chat API (Ollama, LM Studio, vLLM, llama.cpp, OpenRouter, hosted APIs), with
  tool calls and images;
- your own harness over HTTP (`HAI_FX_HARNESS_URL`: each step's input POSTed as JSON, its output returned
  as is) or as a command (`HAI_FX_HARNESS_CMD`: each step's input on stdin, output JSON on stdout).

Setup: `agent/README.md`.
