// mcp-lazy — OpenCode v2 plugin.
//
// Heavy MCP servers stay disconnected until a session needs them. Every server
// named in `defer` starts disabled; the model turns one on with the
// `mcp_enable` tool. The transform reads a Set, so `reload()` re-applies the
// current state and OpenCode reconciles the connections.

const DEFAULT_DEFER = ['ha-mcp', 'tower', 'browse']

export function isDeferred(name, deferred, active) {
  return deferred.includes(name) && !active.has(name)
}

export default {
  id: 'vasilvestre.opencode-mcp-lazy',
  async setup(ctx) {
    const deferred = Array.isArray(ctx.options?.defer) ? ctx.options.defer : DEFAULT_DEFER
    const active = new Set()

    await ctx.mcp.transform((editor) => {
      for (const [name] of editor.list()) {
        if (isDeferred(name, deferred, active)) {
          editor.update(name, (server) => {
            server.disabled = true
          })
        }
      }
    })

    await ctx.tool.transform((editor) => {
      editor.add({
        name: 'mcp_enable',
        description:
          `Connect a deferred MCP server before using its tools. ` +
          `Deferred servers: ${deferred.join(', ') || 'none'}. ` +
          `Call this once, then use the server's tools on your next request.`,
        options: { codemode: false },
        input: {
          type: 'object',
          properties: { name: { type: 'string', enum: deferred } },
          required: ['name'],
          additionalProperties: false,
        },
        execute: async ({ name }) => {
          if (!deferred.includes(name)) {
            return { content: `${name} is not deferred. Use its tools directly.` }
          }
          active.add(name)
          await ctx.mcp.reload()
          return { content: `${name} is connected. Its tools appear on the next request.` }
        },
      })
    })
  },
}
