# AGENTS.md

## What this repo ships

One OpenCode v2 plugin. It disables the MCP servers named in its `defer` option,
so their tools and instructions stay out of the context, and registers one tool,
`mcp_enable`, that connects a server on demand.

## Layout

| File | Role |
| --- | --- |
| `index.js` | Defer parsing, the `mcp.transform` filter, the `mcp_enable` tool |
| `index.test.mjs` | The whole test suite, `node --test` |

## Hard rules

- Only servers named in `defer` are touched. With `"defer": "all"`, every server
  is. A server the user did not defer must stay connected and untouched.
- A server the config disables with `disabled: true` is not deferred: leave it
  alone and keep it out of the `mcp_enable` enum. Name those servers in the tool
  description and answer with "ask the user", so the model stops trying to
  enable one or editing the config to do it.
- Disable with `ctx.mcp.transform`, never by removing the entry. The transform
  runs on every catalog build, so a disabled server stays disabled after a reload.
- `ctx.mcp.reload()` is what actually connects a server. It returns before the
  catalog lands, so the tool-hint capture polls `ctx.tool.list()` a few times;
  replace the poll with a catalog event once the API exposes one.
- Tool hints live in `ctx.storage`, one key per server. They change the
  `mcp_enable` description so the model knows which server has which tools.
- Without options the plugin returns from `setup` and registers nothing. Do not
  register `mcp_enable` for a configuration that defers nothing.
- The plugin's single dependency is `@vasilvestre/opencode-plugin-kit`. No other
  dependency outside `node:` builtins.

## Before you commit

```bash
npm test
node --check index.js
```

## Release

The `Release` workflow publishes when the `package.json` version is absent from
npm. Bump first, push second. `repository` in `package.json` must match the GitHub
repository, or npm rejects the signed provenance.

```bash
npm version patch --no-git-tag-version
git add -A && git commit -m "chore: release X.Y.Z"
git push origin main
```

## Commits

Imperative subject, 72 characters or fewer, no trailing period.
