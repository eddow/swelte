<p align="center">
  <img src="https://raw.githubusercontent.com/emedware/swelte/master/assets/swelte-icon.svg" width="96" height="96" alt="Swelte logo" />
</p>

# `@swelte/mcp`

[![npm version](https://img.shields.io/npm/v/@swelte/mcp.svg)](https://www.npmjs.com/package/@swelte/mcp)
[![npm downloads](https://img.shields.io/npm/dm/@swelte/mcp.svg)](https://www.npmjs.com/package/@swelte/mcp)
[![Support on Ko-fi](https://img.shields.io/badge/Support-Ko--fi-ff5e5b?style=for-the-badge&logo=kofi&logoColor=white)](https://ko-fi.com/emedware)

> 📚 [Documentation](https://swelte.emedware.dev/)

Swelte MCP server — route tree, type contracts, and diagnostics for IDE agents (stdio).

## Usage

```sh
npx @swelte/mcp            # stdio server (takes no args)
swelte-mcp --help         # usage
swelte-mcp --version      # version
```

## Client config

`.vscode/mcp.json`, Claude Code, or equivalent:

```json
{
	"mcpServers": {
		"swelte": {
			"command": "node",
			"args": ["./node_modules/@swelte/mcp/dist/index.js"]
		}
	}
}
```

Or via the bin: `swelte-mcp` (stdio, takes no args).

## Tools

| Tool | What it does |
|------|--------------|
| `list_routes` | Route tree: each `src/routes/**/*.v` mapped to its URL path, RPC functions, and `.svelte` partner |
| `get_route` | One route in detail: V functions with params/return types, structs, and source |
| `check` | `swelte check` diagnostics: orphans, clashes, unknown V types, `backend/` violations |
| `get_config` | Resolved project config (`routesDir`, `libDir`, ports, policy flags) |
| `validate_data_contract` | V response struct vs Svelte 5 `$props()`: matches and mismatches per field |
| `scaffold_route` | Create a route pairing (`+page.v` + `+page.svelte`, or API `.v`): `static` \| `dynamic` \| `api` |
| `explain_bytecode_error` | Map a QuickJS stack trace or wasm trap back to source lines with snippets |

## `check` == `swelte check --format json`

Same source (`collectDiagnostics`), same `{ file, line, kind, message }[]`
shape — the tool wraps it as `{ diagnostics: [...] }`. Use the tool over
MCP; use `swelte check --format json` in scripts/CI where MCP is absent.

## Wasm maps

Every frontend V→C→Emscripten compile emits a name map next to the `.wasm` inside
`.swelte/` (gitignored, never published): dev per-module
`.swelte/dev/<mod>.wasm.map` (+ the kept `<mod>.compile.v` unit) and the
prod bundle `.swelte/app_lib.wasm.map`. `explain_bytecode_error` reads
these to resolve `wasm trap in <fn>` frames to the source `.v` file.
V's wasm backend emits no DWARF/source maps, so resolution is fn-level,
not line-level.

## Design docs

- [MCP](https://github.com/emedware/swelte/blob/master/openspec/specs/agent-tooling/reference.md) — MCP server (built)
- [RPC](https://github.com/emedware/swelte/blob/master/openspec/specs/rpc/reference.md) — `.v` imports, attributes, transport (built)
- [Types](https://github.com/emedware/swelte/blob/master/openspec/specs/type-projection/reference.md) — V → TS projection (built)
