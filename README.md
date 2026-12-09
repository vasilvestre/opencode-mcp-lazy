# opencode-mcp-lazy

Keeps heavy MCP servers disconnected in OpenCode v2 until the model asks for one.

A server named in `defer` starts disabled, so its tools never enter the context
unused. Calling the `mcp_enable` tool connects it:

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

Without `options`, the plugin defers `ha-mcp`, `tower` and `browse`.

## Behaviour

- Servers not listed in `defer` are never touched.
- A server stays connected once enabled, for the life of the server process.
- Enabling runs `ctx.mcp.reload()`, so OpenCode connects the server.
- The tool list is captured per request: the new tools appear on the next one.

Requires OpenCode 2. The plugin has no dependency.
