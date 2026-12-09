# opencode-mcp-lazy

Keeps heavy MCP servers disconnected in OpenCode v2 until the model asks for one.

A server named in `defer`, or every server when `defer` is `"all"`, starts
disabled, so its tools never enter the context unused. Calling the `mcp_enable`
tool connects it:

```text
mcp_enable({ "name": "ha-mcp" })
→ ha-mcp is connected. Its tools appear on the next request.
```

## Install

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/opencode-mcp-lazy",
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

Requires OpenCode 2. The plugin has no dependency.
