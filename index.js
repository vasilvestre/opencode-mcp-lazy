// mcp-lazy — OpenCode v2 plugin.
//
// Heavy MCP servers stay disconnected until a session needs them. Every server
// named in `defer`, or every server when `defer` is "all", starts disabled; the
// model turns one on with the `mcp_enable` tool. The transform reads a Set, so
// `reload()` re-applies the current state and OpenCode reconciles the
// connections.
//
// A disabled server exposes neither tools nor instructions, so its bare name is
// all the model can guess from. The plugin remembers the tools a server listed
// the first time it was enabled and appends them to the description, so
// `tower (tools: nodes, status)` replaces `tower` in every later session.
//
// A server the config already disables stays off and is never offered: the
// user's own `disabled: true` wins over this plugin.

import { appendFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const HINT_PREFIX = 'hint/'
const HINT_TOOLS = 4
const CAPTURE_TRIES = 20
const CAPTURE_DELAY = 500
const PLUGIN_ID = 'opencode-mcp-lazy'

// Opt-in metrics: `log` option or OPENCODE_PLUGIN_LOG. Empty means no-op.
export function resolveLogTarget(value) {
  if (value === true || value === '1') {
    return path.join(homedir(), '.local/share/opencode/plugin-metrics.jsonl')
  }
  if (typeof value === 'string' && value.length > 0) return value
  return null
}

function makeLogger(ctx) {
  const file = resolveLogTarget(ctx.options?.log ?? process.env.OPENCODE_PLUGIN_LOG)
  let ready = false
  return (event, fields) => {
    if (!file) return
    try {
      if (!ready) {
        mkdirSync(path.dirname(file), { recursive: true })
        ready = true
      }
      appendFileSync(
        file,
        JSON.stringify({ ts: new Date().toISOString(), plugin: PLUGIN_ID, event, ...fields }) + '\n',
      )
    } catch {
      // Logging is best-effort and must never break a tool call.
    }
  }
}

export function parseDefer(requested) {
  const names = Array.isArray(requested) ? requested : requested === 'all' ? ['all'] : []
  return { all: names.includes('all'), names: names.filter((name) => name !== 'all') }
}

export function isDeferred(name, config, active) {
  return !active.has(name) && (config.all || config.names.includes(name))
}

// A server the config disables is not deferred: nothing to connect it for.
export function pendingNames(config, known, active, off) {
  const names = config.all ? known : config.names
  return names.filter((name) => !active.has(name) && !off.has(name))
}

// OpenCode rewrites characters outside [A-Za-z0-9_-] in a server name when it
// builds the `<server>_<tool>` tool names, so the prefix must be rewritten too.
export function toolsFromIDs(ids, name) {
  const prefix = `${name.replace(/[^A-Za-z0-9_-]/g, '_')}_`
  return ids.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length))
}

export function describeServer(name, hint) {
  const tools = hint?.tools?.slice(0, HINT_TOOLS)
  return tools?.length ? `${name} (tools: ${tools.join(', ')})` : name
}

async function listHintTools(ctx, name) {
  // shortcut: mcp.reload() returns before the catalog lands, so poll for it.
  // Replace with the MCP catalog event once the plugin API exposes one.
  for (let attempt = 0; attempt < CAPTURE_TRIES; attempt++) {
    const tools = toolsFromIDs((await ctx.tool.list()).map((tool) => tool.id), name)
    if (tools.length) return tools
    await new Promise((resolve) => setTimeout(resolve, CAPTURE_DELAY))
  }
  return []
}

export default {
  id: 'vasilvestre.opencode-mcp-lazy',
  async setup(ctx) {
    const config = parseDefer(ctx.options?.defer)
    if (!config.all && !config.names.length) return

    const log = makeLogger(ctx)
    const active = new Set()
    const known = new Set()
    const off = new Set()
    const hints = new Map()

    const { entries } = await ctx.storage.scan({ prefix: HINT_PREFIX })
    for (const entry of entries) hints.set(entry.key.slice(HINT_PREFIX.length), entry.value)

    const pending = () => pendingNames(config, [...known], active, off)

    const locked = () => [...off].join(', ')

    const describe = () =>
      `Connect a deferred MCP server before using its tools. ` +
      `Deferred: ${pending().map((name) => describeServer(name, hints.get(name))).join(', ') || 'none'}. ` +
      (off.size ? `Disabled in your config, never enable these: ${locked()}. ` : '') +
      `Call this once, then use the server's tools on your next request.`

    const capture = async (name) => {
      const tools = await listHintTools(ctx, name)
      log('hint_captured', { server: name, tools: tools.length })
      if (!tools.length) return
      hints.set(name, { tools })
      await ctx.storage.set(HINT_PREFIX + name, { tools })
      await ctx.tool.reload()
    }

    await ctx.mcp.transform((editor) => {
      known.clear()
      off.clear()
      for (const [name, server] of editor.list()) {
        if (server.disabled) {
          off.add(name)
          continue
        }
        known.add(name)
        if (isDeferred(name, config, active)) {
          editor.update(name, (target) => {
            target.disabled = true
          })
        }
      }
    })

    await ctx.tool.transform((editor) => {
      // Active servers stay in the enum so a second call reaches the
      // "already connected" answer instead of failing input validation.
      const names = [...pending(), ...active]
      editor.add({
        name: 'mcp_enable',
        description: describe(),
        options: { codemode: false },
        input: {
          type: 'object',
          properties: { name: { type: 'string', ...(names.length ? { enum: names } : {}) } },
          required: ['name'],
          additionalProperties: false,
        },
        execute: async ({ name }) => {
          try {
            if (off.has(name)) {
              log('enable', { server: name, result: 'disabled' })
              return { content: `${name} is disabled in your config. Ask the user to enable it; do not edit the config yourself.` }
            }
            if (active.has(name)) {
              if (!hints.has(name)) void capture(name).catch(() => {})
              log('enable', { server: name, result: 'already_connected' })
              return { content: `${name} is already connected. Its tools are available.` }
            }
            if (!pending().includes(name)) {
              log('enable', { server: name, result: 'not_deferred' })
              return { content: `${name} is not a deferred server. Known servers: ${[...known].join(', ') || 'none'}.` }
            }
            active.add(name)
            await ctx.mcp.reload()
            void capture(name).catch(() => {})
            log('enable', { server: name, result: 'connected' })
            return { content: `${name} is connected. Its tools appear on the next request.` }
          } catch (error) {
            log('enable', { server: name, result: 'error' })
            throw error
          }
        },
      })
    })
  },
}
