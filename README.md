# opencode-mcp-lazy

Keeps heavy MCP servers disconnected in OpenCode v2 until the model asks for one.

This project is not built by the OpenCode team and is not affiliated with it in any way.

Only OpenCode v2 is supported. OpenCode v1 is not.

A server named in `defer`, or every server when `defer` is `"all"`, starts
disabled, so its tools never enter the context unused. Calling the `mcp_enable`
tool connects it:

```text
mcp_enable({ "name": "ha-mcp" })
→ ha-mcp is connected. Its tools appear on the next request.
```

## Install

```bash
opencode plugin add @vasilvestre/opencode-mcp-lazy
```

For options, use the object form in `opencode.jsonc`:

```jsonc
{
  "plugins": [
    {
      "package": "@vasilvestre/opencode-mcp-lazy",
      "options": { "defer": ["ha-mcp", "tower", "browse"] }
    }
  ]
}
```

Defer everything with `"defer": "all"`. Every server is disabled then, including
the ones you add later, and the enum of `mcp_enable` follows the configured
servers.

Without `options`, the plugin defers nothing and does not register the tool.

## Behaviour

- Servers not in `defer` are never touched. With `"all"`, every server is.
- A server your config disables with `disabled: true` stays off and never appears in the `mcp_enable` enum. The tool names it as disabled and tells the model to ask you.
- A server stays connected once enabled, for the life of the server process.
- Enabling runs `ctx.mcp.reload()`, so OpenCode connects the server.
- The tool list is captured per request: the new tools appear on the next one.

## Remembered tools

A disabled server exposes no tools and no instructions, so its bare name is all
the model can guess from. After the first `mcp_enable`, the plugin reads the
tools the server listed and keeps their names:

```text
before:  Deferred: tower
after:   Deferred: tower (tools: nodes, status, containers)
```

The description of `mcp_enable` changes, so the model picks the right server
without asking. Hints live in plugin storage, one key per server, and cost one
poll of the tool list the first time only.

## Measure the savings

A connected server costs its tools plus its instructions on every request. Run
the same prompt with the same model, once with nothing deferred and once with
`"defer": "all"`:

```bash
opencode run --standalone --format json "ok" | grep -o '"input":[0-9]*'
```

On one machine with 12 servers, the first request took 30565 input tokens with
every server connected, and 28336 with every server deferred: 2229 tokens per
session, 7.3%.

Defer only a few servers and the measure moves between runs, because a server
still connecting when the first request starts contributes nothing that run.
Compare the two extremes, or wait long enough for the catalog to settle.

## Metrics log

The plugin can append one JSON line per event to a file. Logging is off by default. Set the `log` option in `opencode.jsonc`, or the `OPENCODE_PLUGIN_LOG` environment variable:

```jsonc
{
  "plugins": [
    {
      "package": "@vasilvestre/opencode-mcp-lazy",
      "options": { "defer": "all", "log": true }
    }
  ]
}
```

| `log` value | Target file |
| --- | --- |
| absent or empty | nothing is written |
| `true` or `"1"` | `~/.local/share/opencode/plugin-metrics.jsonl` |
| any other string | that path |

The `log` option wins over the environment variable. The plugin creates the parent directory on the first write. A write failure is ignored, so logging never breaks a tool call.

Each line has `ts` (ISO 8601), `plugin` (`opencode-mcp-lazy`), `event`, and the fields below:

| `event` | Fields | Meaning |
| --- | --- | --- |
| `enable` | `server`, `result` | One `mcp_enable` call. `result` is `connected`, `already_connected`, `not_deferred`, `disabled` or `error` |
| `hint_captured` | `server`, `tools` | One hint capture run. `tools` is the number of tools found |

Requires OpenCode 2. The plugin's single dependency is `@vasilvestre/opencode-plugin-kit`.
