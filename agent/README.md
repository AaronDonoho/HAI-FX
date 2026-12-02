# Your own agent in the HAI-FX Studio

Every ask in the Studio's Ask box (and "Have … build it properly") can run on your own harness and
model, with the same page tools as the built-in Anthropic API client. When you set an agent address and
also have an Anthropic key, a picker next to the Ask button chooses between the two. Asks run in parallel and keep running while you open other effects.

The page reaches your agent over HTTP: run the adapter, then put its address in the Studio's **Settings →
Your own agent** (with only an address set, every ask goes to your agent). `node tools/serve.mjs` does both
steps for you when `.env` at the top of the repository names a backend: it starts the adapter and tells the
page its address, so Ask needs no settings at all.

```bash
HAI_FX_BASE_URL=http://localhost:11434/v1 HAI_FX_MODEL=<your model> HAI_FX_TOKEN=<long random string> node agent/hai-fx-agent.mjs --http 8787
```

Address: `http://127.0.0.1:8787/mcp/<token>`. The token keeps other pages and people off your model. The
adapter answers browser requests from any page that knows the address (it sends CORS headers), so this
works with the local Studio (`node tools/serve.mjs`) and with a hosted one. A hosted Studio served over
HTTPS may be stopped by the browser from calling a plain `http://` address (mixed content or local-network
rules, which differ by browser): put the adapter behind HTTPS then, or use the local Studio.

The same adapter also runs over stdio (`node agent/hai-fx-agent.mjs`, no `--http`) for any MCP client.

## Backends

| Environment | Uses |
|---|---|
| `HAI_FX_BASE_URL`, `HAI_FX_MODEL`, optional `HAI_FX_API_KEY` | any OpenAI-compatible chat API: Ollama, LM Studio, vLLM, llama.cpp server, OpenRouter, hosted APIs. Pick a model with tool calling; one that reads images also uses the rendered previews. Requests are streamed, so a reasoning model that thinks for minutes before its first word is not cut off by a gateway idle timeout. |
| `HAI_FX_HARNESS_URL` | your own harness: each protocol step is POSTed as JSON and its JSON reply is returned as is. |
| `HAI_FX_HARNESS_CMD` | your own harness as a command: step JSON on stdin, reply JSON on stdout (one process per step: keep state by `job` id or in `state`). |
| `HAI_FX_NAME` | the name shown in the Studio's picker. |
| `HAI_FX_REASONING_EFFORT` | how hard the model thinks before answering, sent as `reasoning_effort` (`low`, `medium`, `high`). A reasoning model can spend 50k tokens thinking — minutes per ask, and it sometimes runs out of room before writing anything. `low` answered the same asks here in seconds. Unset leaves the server's default. |
| `HAI_FX_MAX_TOKENS` | room for one answer (default 16000). A reasoning model spends most of it thinking; when a turn runs out mid-answer the adapter retries once with twice the room, up to `HAI_FX_MAX_TOKENS_CEILING` (default 64000). |

Each turn logs one line on stderr (`finish_reason`, content and reasoning length): when a model
answers with nothing, that line says whether it ran out of room or returned prose.

The protocol your harness speaks is in `PROTOCOL.md`: four ops (`start`, `continue`, `poll`, `cancel`) and
four replies (`tools`, `pending`, `done`, `error`).
