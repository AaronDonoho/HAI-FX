# Your own agent in the HAI-FX Studio

The Studio's Ask box has a picker next to the Ask button: **Claude** or **your agent**. Pick your agent
and every ask (and "Have … build it properly") runs on your harness and model, with the same page tools
Claude uses. Asks run in parallel and keep running while you open other effects.

The page reaches your agent through an MCP server (asks to your agent before it is set up end with these
steps). Two ways to provide one:

## A. Local server in the Claude desktop app (simplest)

Add to the app's MCP config (Settings → Developer → Edit config, `claude_desktop_config.json`), then
restart the app:

```json
{
  "mcpServers": {
    "hai-fx-agent": {
      "command": "node",
      "args": ["/path/to/hai-fx/agent/hai-fx-agent.mjs"],
      "env": { "HAI_FX_BASE_URL": "http://localhost:11434/v1", "HAI_FX_MODEL": "<your model>" }
    }
  }
}
```

The server's name must be exactly `hai-fx-agent`. Open the Studio in the desktop app; the first ask asks
you to allow it.

## B. A claude.ai connector (any Claude app)

Run the adapter where claude.ai can reach it over HTTPS (behind your reverse proxy or a tunnel):

```bash
HAI_FX_BASE_URL=… HAI_FX_MODEL=… HAI_FX_TOKEN=<long random string> node agent/hai-fx-agent.mjs --http 8787
```

Then in claude.ai: Settings → Connectors → Add custom connector, name it exactly **HAI-FX Agent**, URL
`https://<your host>/mcp/<token>`. The token keeps strangers off your model.

## Backends

| Environment | Uses |
|---|---|
| `HAI_FX_BASE_URL`, `HAI_FX_MODEL`, optional `HAI_FX_API_KEY` | any OpenAI-compatible chat API: Ollama, LM Studio, vLLM, llama.cpp server, OpenRouter, hosted APIs. Pick a model with tool calling; one that reads images also uses the rendered previews. |
| `HAI_FX_HARNESS_URL` | your own harness: each protocol step is POSTed as JSON and its JSON reply is returned as is. |
| `HAI_FX_HARNESS_CMD` | your own harness as a command: step JSON on stdin, reply JSON on stdout (one process per step: keep state by `job` id or in `state`). |
| `HAI_FX_NAME` | the name shown in the Studio's picker. |

The protocol your harness speaks is in `PROTOCOL.md`: four ops (`start`, `continue`, `poll`, `cancel`) and
four replies (`tools`, `pending`, `done`, `error`).
