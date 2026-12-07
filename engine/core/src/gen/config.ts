// `svelte.config.js` loading + `.swelte/` harness rendering.
// `svelte.config.js` is the single source of truth (typed as SvelteConfig
// + our `swelte` key); everything under `.swelte/` is derived.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { SvelteConfig as SvelteBaseConfig } from '@sveltejs/vite-plugin-svelte'
import { type ImageOptions, normalizeImages } from '../commands/images.js'
import { normalizeOutbox, type OutboxOptions } from '../vite/outbox.js'
import { dedupPlugins } from '../vite/plugins.js'
import type { SweltePlugin } from '../vite/types.js'

export interface SwelteOptions {
	compat?: 'none' | 'sveltekit'
	/** Action query syntax: `'named'` (default, `?/save`) or `'legacy'` (`?save` / `?q=save`).
	 *  `compat: 'sveltekit'` no longer changes the default — it only selects
	 *  nested data/form props, `$app/state` and the `$app/forms` adapter. */
	actionQuery?: 'legacy' | 'named'
	name?: string
	routesDir?: string
	libDir?: string
	outDir?: string
	distDir?: string
	port?: number
	corsOrigin?: string
	/** URL trailing-slash policy: 'always' | 'never' | 'ignore' (default 'ignore' = today's behavior). */
	trailingSlash?: 'always' | 'never' | 'ignore'
	/** Base path for generated URLs (SvelteKit `paths.base` equivalent). Default ''. */
	base?: string
	/** Assets prefix for generated URLs (`paths.assets` equivalent). Defaults to base. */
	assets?: string
	/** Content-Security-Policy value; when set, transformIndexHtml injects the meta tag. */
	csp?: string
	/** CSRF origin check: 'ignore' (default) or 'enforce' (reject cross-origin mutating requests). */
	csrf?: 'ignore' | 'enforce'
	/** Honor `?_method=` override before verb dispatch. Default false. */
	methodOverride?: boolean
	/** App version stamp (SvelteKit `version` equivalent). Defaults to package.json version. */
	version?: string
	/** Opt-in service worker (SvelteKit `serviceWorker` lite). Default off.
	 *  `register?: 'auto' | 'manual'` — when enabled, `swelte build` emits
	 *  additive `dist/sw.js` (hand-rolled, no workbox dep) and injects a
	 *  same-origin registration snippet; `manual` emits the file but skips
	 *  the snippet so the app registers itself. Env `SWELTE_SW=1` forces on. */
	serviceWorker?: { enabled?: boolean; register?: 'auto' | 'manual'; outbox?: OutboxOptions | null }
	/** Prerender/SSG crawl (SvelteKit `entries` + `prerender` lite). Default off.
	 *  `entries?: 'static' | 'all'` — `static` crawls only static routes
	 *  (no `[param]`), `all` also executes sibling `entries.ts` exports for
	 *  dynamic segments. `concurrency` bounds the crawl. Additive
	 *  `dist/*.html` only - runtime/SPA-first defaults never change. */
	prerender?: SweltePrerenderOptions
	/** Public queryless page cache: path-prefix to TTL in seconds. Native
	 *  SSR regenerates in the background and atomically replaces cached HTML. */
	isr?: Record<string, number>
	/** Host-native PNG/JPEG resizing to WebP, compiled only during builds. */
	images?: ImageOptions[]
	/** Deploy-target shims (packaging only, no Node runtime). `static`
	 *  asserts no `dist/server` consumer is needed... (see normalize). */
	target?: 'auto' | 'static' | 'node' | 'edge'
	/** Client code-splitting: `'layout'` (default) emits one lazy chunk per
	 *  `+route.svelte` subtree (folder without a wrapper bubbles into the
	 *  parent chunk); `'single'` emits static imports (one JS + one CSS);
	 *  `'route'` emits one lazy chunk per leaf. CSS follows JS (`import()`
	 *  + `cssCodeSplit`); `src/app.css` stays in the entry; `+error` +
	 *  matcher table stay eager. Env `SWELTE_CHUNKING` wins. */
	chunking?: 'single' | 'layout' | 'route'
	/** Cross-build OS (`swelte build --target-os` fallback). `linux` |
	 *  `macos` | `windows` — passed as `-os <os>` to the `v -o` server
	 *  link. Unset = host-native. CLI flag wins, `SWELTE_TARGET_OS` env
	 *  middle, this config last. `build`-only: `dev`/`preview`/`test`
	 *  stay host-native. QJS projects cross only via the zig-cc wrapper
	 *  (per-OS-ARCH `libqjs-<os>-<arch>.a`); without it the build fails
	 *  fast instead of silently linking the wrong ABI.
	 *  WASM untouched: always `-os browser`. */
	targetOs?: 'linux' | 'macos' | 'windows' | string
	/** Cross-build arch (`swelte build --target-arch` fallback). `amd64` |
	 *  `arm64` (`x64`/`x86_64`/`aarch64` aliases accepted) — passed as
	 *  `-arch <arch>` to the `v -o` server link. Unset = host-native.
	 *  Same CLI > `SWELTE_TARGET_ARCH` env > config precedence as targetOs.
	 *  Declaring it lets `npm i` prep the machine: `@swelte/vvm`
	 *  postinstall downloads zig + writes the `zig-cc-<os>-<arch>`
	 *  wrapper `swelte build` uses as `-cc` for that target. */
	targetArch?: 'amd64' | 'arm64' | string
	/** C compiler for the V backend link (`v -o ... -cc <cc>`).
	 *  `true` forces `-cc <auto>` (system cc, else the vvm-managed host
	 *  zig-cc wrapper) on a compile the detector would otherwise link
	 *  natively under tcc — for C the detector can't see. A string is
	 *  used verbatim as the `v -cc` path (a project-pinned
	 *  gcc/clang/zig wrapper, e.g. a hermetic toolchain path).
	 *  Unset (default) = auto only when needed: detector hit, real QJS
	 *  bridge, or cross-build. CLI `--cc` wins, `SWELTE_CC` env middle
	 *  (`1`/`true` = force, path = verbatim), this config last. */
	cc?: boolean | string
	/** Offline fallback page (opt-in service worker remainder): precached
	 *  `dist/offline.html` served by `sw.js` on navigation failure. */
	offline?: SwelteOfflineOptions
}

/** Back-compat alias: the `swelte` key payload. */
export type { SwelteOptions as SwelteConfigOptions }

/** Project config: standard Svelte config + our `swelte` key. */
export type SwelteConfig = SvelteBaseConfig & {
	swelte?: SwelteOptions
}

/** Back-compat alias: the `swelte` key payload. */
export interface SweltePrerenderOptions {
	entries?: 'static' | 'all' | 'off'
	concurrency?: number
}

export interface SwelteOfflineOptions {
	fallback?: boolean | string
}

/** Resolved config: optionals filled, nested unions widened so `Required`
 *  stays sound (TS `Required` does not distribute into nested optionals). */
export interface ResolvedSwelteOptions
	extends Omit<
		Required<SwelteOptions>,
		'prerender' | 'offline' | 'target' | 'targetOs' | 'targetArch'
	> {
	prerender: { entries: 'static' | 'all' | 'off'; concurrency: number }
	offline: { fallback: string }
	target: 'auto' | 'static' | 'node' | 'edge'
	/** Cross-build OS: `linux` | `macos` | `windows` or `''` (= host-native). */
	targetOs: 'linux' | 'macos' | 'windows' | ''
	/** Cross-build arch: `amd64` | `arm64` or `''` (= host-native). */
	targetArch: 'amd64' | 'arm64' | ''
	/** Explicit C compiler: `''` (= auto) | `true` (= force `-cc <auto>`) | path (verbatim `v -cc`). */
	cc: '' | true | string
}

/** Build the project config: `preprocess` + friends stay enumerable for the
 * svelte() vite plugin, while the `swelte` key is attached NON-enumerable.
 * That keeps it in the file for illustration and readable via `loadConfig`
 * (which re-imports the module and reads `.swelte` off the namespace), but
 * invisible to `Object.keys` — so `validateInlineOptions` in
 * vite-plugin-svelte no longer warns `invalid plugin options "swelte"` and
 * projects never strip it by hand. Deep-clone first: the same object
 * reference also feeds `svelte()`, and deleting the key there would drop it
 * for `loadConfig` too. Symbol-keyed storage would survive a spread but not
 * a fresh `import()` — non-enumerable string key does both. */
export function defineConfig(config: SwelteConfig): SvelteBaseConfig {
	const { swelte, ...rest } = config
	const out = { ...rest } as SvelteBaseConfig & { swelte?: SwelteOptions }
	if (swelte !== undefined) {
		Object.defineProperty(out, 'swelte', {
			value: swelte,
			writable: true,
			configurable: true,
			enumerable: false,
		})
	}
	return out
}

const DEFAULTS: Required<Pick<SwelteOptions, 'routesDir' | 'libDir' | 'outDir' | 'distDir'>> = {
	routesDir: 'src/routes',
	libDir: 'src/lib',
	outDir: '.swelte',
	distDir: 'dist',
}

function normalize(raw: SwelteOptions | null | undefined): ResolvedSwelteOptions {
	const r = (raw ?? {}) as SwelteOptions
	return {
		name: String(r.name ?? ''),
		compat: r.compat === 'sveltekit' ? 'sveltekit' : 'none',
		actionQuery: r.actionQuery === 'legacy' ? 'legacy' : 'named',
		routesDir: String(r.routesDir ?? DEFAULTS.routesDir),
		libDir: String(r.libDir ?? DEFAULTS.libDir),
		outDir: String(r.outDir ?? DEFAULTS.outDir),
		distDir: String(r.distDir ?? DEFAULTS.distDir),
		port: typeof r.port === 'number' && Number.isFinite(r.port) ? r.port : 8131,
		corsOrigin: String(r.corsOrigin ?? ''),
		trailingSlash:
			r.trailingSlash === 'always' || r.trailingSlash === 'never' || r.trailingSlash === 'ignore'
				? r.trailingSlash
				: 'ignore',
		base: String(r.base ?? ''),
		assets: String(r.assets ?? r.base ?? ''),
		csp: String(r.csp ?? ''),
		csrf: r.csrf === 'enforce' ? 'enforce' : 'ignore',
		methodOverride: r.methodOverride === true,
		version: String(r.version ?? ''),
		serviceWorker: normalizeServiceWorker(r.serviceWorker),
		prerender: normalizePrerender(r.prerender),
		isr: normalizeIsr(r.isr),
		images: normalizeImages(r.images),
		target: normalizeTarget(r.target),
		targetOs: normalizeTargetOs(r.targetOs),
		targetArch: normalizeTargetArch(r.targetArch),
		cc: normalizeCC(r.cc),
		offline: normalizeOffline(r.offline),
		chunking: normalizeChunking(r.chunking),
	} as ResolvedSwelteOptions
}

function normalizeChunking(raw: SwelteOptions['chunking']): 'single' | 'layout' | 'route' {
	const env = String(process.env.SWELTE_CHUNKING ?? '').trim()
	if (env === 'single' || env === 'layout' || env === 'route') return env
	if (raw === 'single' || raw === 'layout' || raw === 'route') return raw
	return 'layout'
}

function normalizePrerender(raw: SwelteOptions['prerender']): {
	entries: 'static' | 'all' | 'off'
	concurrency: number
} {
	const r = (raw ?? {}) as { entries?: unknown; concurrency?: unknown }
	const c =
		typeof r.concurrency === 'number' && Number.isFinite(r.concurrency) && r.concurrency > 0
			? Math.floor(r.concurrency)
			: 4
	return {
		entries: r.entries === 'all' ? 'all' : r.entries === 'static' ? 'static' : 'off',
		concurrency: c,
	}
}

function normalizeIsr(raw: SwelteOptions['isr']): Record<string, number> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
	const out: Record<string, number> = {}
	for (const [k, v] of Object.entries(raw)) {
		if (typeof k !== 'string' || k === '') continue
		const n = typeof v === 'number' ? v : Number(v)
		if (!Number.isFinite(n) || n <= 0) continue
		out[k] = Math.floor(n)
	}
	return out
}

function normalizeTarget(raw: SwelteOptions['target']): ResolvedSwelteOptions['target'] {
	if (raw === 'static' || raw === 'node' || raw === 'edge') return raw
	return 'auto'
}

/** Lenient `swelte.cc` normalize: `true` stays force, a trimmed non-empty
 *  string stays a verbatim path, everything else (`false`, `''`,
 *  unknown) → `''` (= auto). Never throws. */
function normalizeCC(raw: SwelteOptions['cc']): ResolvedSwelteOptions['cc'] {
	if (raw === true) return true
	if (typeof raw === 'string') {
		const s = raw.trim()
		if (s === '') return ''
		const low = s.toLowerCase()
		if (low === 'true' || low === '1' || low === 'yes') return true
		if (low === 'false' || low === '0' || low === 'no' || low === 'off') return ''
		return s
	}
	return ''
}

/** Lenient `swelte.targetArch` normalize: known arch (case-insensitive,
 *  `x64`/`x86_64`/`aarch64` aliases accepted) or `''` (= host-native).
 *  Never throws — CLI/env validation reports. */
function normalizeTargetArch(
	raw: SwelteOptions['targetArch']
): ResolvedSwelteOptions['targetArch'] {
	const v = String(raw ?? '')
		.trim()
		.toLowerCase()
	if (v === 'amd64' || v === 'x64' || v === 'x86_64' || v === 'x86-64') return 'amd64'
	if (v === 'arm64' || v === 'aarch64') return 'arm64'
	return ''
}

/** Lenient `swelte.targetOs` normalize: known OS (case-insensitive) or
 * `''` (= host-native). Never throws — CLI/env validation reports. */
function normalizeTargetOs(raw: SwelteOptions['targetOs']): ResolvedSwelteOptions['targetOs'] {
	const v = String(raw ?? '')
		.trim()
		.toLowerCase()
	if (v === 'linux' || v === 'macos' || v === 'windows') return v
	return ''
}

function normalizeOffline(raw: SwelteOptions['offline']): { fallback: string } {
	const r = (raw ?? {}) as { fallback?: unknown }
	// Disabled unless explicitly configured: `true` = default `offline.html`,
	// string = custom precache path. `false`/missing/anything else = off.
	if (r.fallback === true) return { fallback: 'offline.html' }
	if (typeof r.fallback === 'string' && r.fallback !== '') return { fallback: r.fallback }
	return { fallback: 'off' }
}

function normalizeServiceWorker(
	raw: SwelteOptions['serviceWorker']
): Required<Required<SwelteOptions>['serviceWorker']> {
	const r = (raw ?? {}) as { enabled?: unknown; register?: unknown }
	return {
		enabled: r.enabled === true,
		register: r.register === 'manual' ? 'manual' : 'auto',
		outbox: normalizeOutbox((raw as { outbox?: unknown } | undefined)?.outbox),
	}
}

/** Load `<root>/svelte.config.js` (default export), reading the `swelte` key;
 *  missing file/key falls back to `<root>/package.json`'s `swelte` key
 *  (deploy-target declaration lives with the package, e.g. docs-site's
 *  targetOs/targetArch that `npm i` uses to prep zig), then to defaults. */
export async function loadConfig(root: string): Promise<ResolvedSwelteOptions> {
	const dir = resolve(root)
	const files = [
		join(dir, 'svelte.config.js'),
		join(dir, 'svelte.config.mts'),
		join(dir, 'svelte.config.ts'),
	]
	for (const file of files) {
		if (!existsSync(file)) continue
		try {
			const mod = (await import(`${pathToFileURL(file).href}?t=${Date.now()}`)) as {
				default?: SwelteConfig | SwelteOptions
			}
			const d = mod.default as SwelteConfig | SwelteOptions | undefined
			if (!d) return normalize(readPackageSwelte(dir))
			// svelte.config.* carries our fields under the `swelte` key
			// (non-enumerable since defineConfig hides it from the svelte()
			// plugin — direct access still reads it).
			const maybeSwelte = (d as SwelteConfig).swelte as SwelteOptions | undefined
			const opts = maybeSwelte ?? (d as SwelteOptions)
			return normalize(mergePackageSwelte(dir, opts))
		} catch (e) {
			// Never silent: a syntax error in svelte.config.js previously
			// fell back to defaults (wrong dirs, confusing codegen).
			console.warn(`[swelte] ${file} failed to load, using defaults: ${(e as Error).message}`)
			return normalize(readPackageSwelte(dir))
		}
	}
	return normalize(readPackageSwelte(dir))
}

/** Recover the `swelte(...)` plugin options from the project's
 *  `vite.config.ts` — for CLI commands (`build`/`dev`/`test`) that never
 *  load the Vite config but must generate() with the real plugins.
 *  Returns {} when the config or the swelte plugin can't be loaded
 *  (parity-only projects: byte-identical to today).
 *
 *  Mechanism: dynamically import vite.config.ts, normalize the export
 *  (object | function | promise), flatten `plugins` (the ssr-qjs wrapper
 *  returns `[core, adapter]`), and read the non-enumerable
 *  `__swelteOptions` core stashes on its plugin instance. Never throws. */
export async function loadProjectSwelteOptions(root: string): Promise<Record<string, unknown>> {
	try {
		const dir = resolve(root)
		const files = [
			join(dir, 'vite.config.ts'),
			join(dir, 'vite.config.mts'),
			join(dir, 'vite.config.js'),
			join(dir, 'vite.config.mjs'),
		]
		let configFile: string | null = null
		for (const f of files) {
			if (existsSync(f)) {
				configFile = f
				break
			}
		}
		if (!configFile) return {}
		const mod = (await import(`${pathToFileURL(configFile).href}?t=${Date.now()}`)) as {
			default?: unknown
		}
		let exported = mod.default
		// defineConfig identity: object, or (env) => object|promise.
		if (typeof exported === 'function') {
			exported = (exported as (env: unknown) => unknown)({
				command: 'build',
				mode: 'production',
			})
			if (exported && typeof (exported as Promise<unknown>).then === 'function') {
				exported = await exported
			}
		}
		const plugins = (exported as { plugins?: unknown })?.plugins
		if (!plugins) return {}
		const flat: unknown[] = Array.isArray(plugins) ? plugins.flat(Infinity) : [plugins]
		for (const p of flat) {
			if (!p || typeof p !== 'object') continue
			const opts = (p as Record<string, unknown>).__swelteOptions
			if (opts && typeof opts === 'object') return opts as Record<string, unknown>
		}
		return {}
	} catch {
		return {}
	}
}

/** Resolve configured plugins consistently for dev/check/build/CLI.
 *  Reads `swelte.plugins` from the project config (Vite entry), dedupes by
 *  `name` (first wins) and returns registration order: init order for
 *  startup (`mainInner`), reverse for cleanup (`shutdown`), failure when a
 *  plugin entry is malformed. `SWELTE_PLUGINS` env is CLI-only discovery
 *  (see `cli.ts loadPluginPackages`) — never merged here. */
export async function loadProjectSweltePlugins(root: string): Promise<SweltePlugin[]> {
	const opts = await loadProjectSwelteOptions(root)
	const plugins = (opts?.plugins ?? []) as SweltePlugin[]
	for (const plugin of plugins) {
		if (!plugin || typeof plugin.name !== 'string' || !plugin.name)
			throw new Error('[swelte] plugin needs a name')
	}
	return dedupPlugins(plugins)
}

/** Read `<dir>/package.json`'s `swelte` key (deploy-target declaration).
 *  Never throws — missing/malformed = {}. */
function readPackageSwelte(dir: string): SwelteOptions {
	try {
		const pkg = join(dir, 'package.json')
		if (!existsSync(pkg)) return {}
		const sw = (JSON.parse(readFileSync(pkg, 'utf8')) as { swelte?: unknown }).swelte
		if (!sw || typeof sw !== 'object' || Array.isArray(sw)) return {}
		return sw as SwelteOptions
	} catch {
		return {}
	}
}

/** svelte.config wins field-by-field; package.json fills the gaps the
 *  config file leaves unset (so `swelte.targetOs` in package.json is a
 *  real fallback, not dead config). Explicit `''`/undefined in the file
 *  still count as unset — normalize() treats them as host-native anyway. */
function mergePackageSwelte(dir: string, fileOpts: SwelteOptions): SwelteOptions {
	const pkg = readPackageSwelte(dir)
	if (Object.keys(pkg).length === 0) return fileOpts
	const out = { ...pkg, ...fileOpts }
	// svelte.config `targetOs: ''` must not clobber package.json's value:
	// re-apply package fields the file left empty/undefined. Same for
	// `cc` (an explicit path/`true` in either file counts as set).
	for (const k of ['targetOs', 'targetArch', 'cc'] as const) {
		const fv = (fileOpts as Record<string, unknown>)[k]
		const pv = (pkg as Record<string, unknown>)[k]
		if ((fv === '' || fv === undefined) && pv !== undefined && pv !== '') {
			;(out as Record<string, unknown>)[k] = pv
		}
	}
	return out
}

/** Resolve the on-disk templates dir (works from src/ and dist/). */
export function templatesDir(fromUrl: string): string {
	const here = dirname(fileURLToPath(fromUrl))
	const candidates = [
		join(here, '..', '..', 'templates'), // dist/gen/*.js -> dist/../templates
		join(here, '..', 'templates'), // dist/*.js -> dist/../templates
		join(here, 'templates'), // src/gen/*.ts edge
		join(here, '..', '..', 'src', '..', 'templates'),
	]
	for (const c of candidates) {
		if (existsSync(join(c, 'harness', 'server.v'))) return c
	}
	// Fallback: source tree relative to this file (dev via tsx/vite).
	return join(here, '..', '..', 'templates')
}

/** Render the server harness: skeleton from templates/ + user hooks from
 *  `src/app.v` (`@[startup]` runs once in main, `@[reroute]` rewrites
 *  host/path in before_request, `@[error]` sanitizes error messages)
 *  plus plugin harness fragments (`fragments`, e.g. Plus cron spawn loops).
 *  Absent hooks → byte-identical skeleton. */
// Apply whole-fn adapter patches (`SweltePluginHarness.patch`):
// `// [swelte] patch:<name>` anchor + the following `fn <name>(...) { ... }`
// (brace-balanced) is replaced by the adapter body. Core is SSR-blind:
// adapters (e.g. `@swelte/ssr-qjs`) override `swelte_ssr_enabled` and
// `swelte_render_detailed`; core never reads `SWELTE_SSR*` itself.
// The body may prepend helpers before the `fn <name>(` line (e.g. the
// sidecar envelope parser) — everything from the anchor comment through
// the replaced fn's closing brace is swapped for the body.
function applyHarnessPatches(src: string, patch?: Record<string, string>): string {
	if (!patch) return src
	for (const [name, body] of Object.entries(patch)) {
		const anchor = `// [swelte] patch:${name}`
		const at = src.indexOf(anchor)
		if (at < 0) {
			src += `\n// [swelte] patch anchor missing for '${name}' — harness template changed.\n`
			continue
		}
		const fnAt = src.indexOf(`fn ${name}(`, at)
		if (fnAt < 0) {
			src += `\n// [swelte] patch fn missing for '${name}' — harness template changed.\n`
			continue
		}
		const openAt = src.indexOf('{', fnAt)
		if (openAt < 0) continue
		let depth = 0
		let i = openAt
		for (; i < src.length; i++) {
			if (src[i] === '{') depth++
			else if (src[i] === '}') {
				depth--
				if (depth === 0) break
			}
		}
		const inject = body.endsWith('\n') ? body.slice(0, -1) : body
		src = `${src.slice(0, at)}${inject}\n${src.slice(i + 1)}`
	}
	return src
}

export function renderHarness(
	_config: Required<SwelteOptions>,
	fromUrl: string,
	hooks?: {
		startupBody?: string
		shutdownBody?: string
		reportBody?: string
		reportParam?: string
		rerouteBody?: string
		errorBody?: string
		/** Room-mode SSE present (future.md #4): harness imports the backend
		 *  hub module so `swelte_sse_produce` can own subscriptions. */
		roomSse?: boolean
	},
	fragments?: {
		imports?: string
		main?: string
		mainInner?: string
		shutdown?: string
		patch?: Record<string, string>
	}[]
): string {
	const file = join(templatesDir(fromUrl), 'harness', 'server.v')
	let src = readFileSync(file, 'utf8')
	src = src.replaceAll(
		'@SWELTE_HARNESS_DIR@',
		dirname(file).replaceAll('\\', '/').replaceAll('"', '\\"')
	)
	// Adapter whole-fn overrides first (e.g. ssr-qjs `swelte_ssr_enabled` /
	// `swelte_render_detailed`); anchors live in the template, core stays
	// SSR-blind.
	for (const frag of fragments ?? []) src = applyHarnessPatches(src, frag.patch)
	if (hooks?.shutdownBody !== undefined)
		src = src.replace('\t// [swelte] shutdown-hook', hooks.shutdownBody)
	if (hooks?.reportBody !== undefined)
		src = src.replace(
			'\t// [swelte] report-hook',
			`\t(fn (${hooks.reportParam ?? 'event'} SwelteReport) ! {\n${hooks.reportBody}\n\t})(event) or { eprintln('[swelte:report] status=error') }`
		)
	if (hooks?.roomSse && !src.includes('import backend'))
		src = src.replace('import veb', `import backend\nimport veb`)
	if (hooks?.roomSse) {
		src = src.replace(
			'\t// [swelte] room-subscribe',
			'\tbackend.hub_lock()\n\tid := backend.hub_add(room, ch)\n\tbackend.hub_unlock()\n\tsubs.entries << SwelteSubscription{room, id}'
		)
		src = src.replace(
			'\t// [swelte] room-release',
			'\tbackend.hub_lock()\n\tfor entry in subs.entries { backend.hub_remove(entry.room, entry.id) }\n\tbackend.hub_unlock()'
		)
		// Room mode (future.md #4): the harness owns the subscription.
		// `sub(room)` subscribes; `emit` pushes hub messages. The route fn
		// returns when IT decides — then we unsubscribe everything left
		// behind. Hub state lives in the backend hub module (imported
		// above); main reaches it only through backend's pub fns.
		const anchor =
			'\t// [swelte] room-mode\n\tif routes.swelte_sse_is_room(job.prefix) {\n\t\t// (room branch spliced here when hooks.roomSse)\n'
		const branch = [
			'\t// [swelte] room-mode',
			'\tif routes.swelte_sse_is_room(job.prefix) {',
			'\t\tsub := fn [job] (room string) chan string {',
			'\t\t\treturn swelte_room_subscribe(room, job.subscriptions)',
			'\t\t}',
			'\t\temit := fn [job] (e string) bool {',
			'\t\t\tpacket := [e]',
			'\t\t\tselect {',
			'\t\t\t\t_ := <-job.done { return false }',
			'\t\t\t\tjob.pch <- packet { return true }',
			'\t\t\t}',
			'\t\t\treturn false',
			'\t\t}',
			'\t\troutes.swelte_sse_room_for(job.prefix, job.qualifier, job.req, sub, emit) or { swelte_stream_report(job.req, err.msg()) }',
		].join('\n')
		if (src.includes(anchor)) src = src.replace(anchor, `${branch}\n`)
		else src += '\n// [swelte] room-mode anchor missing — harness template changed.\n'
	}
	// WS section: verify anchors when room/WS present (stays verbatim,
	// backend hub is imported), strip to a 404 stub when absent.
	if (hooks?.roomSse) {
		const wsStart = src.indexOf('// [swelte] ws-section\n')
		const wsEnd = src.indexOf('// [swelte] ws-section-end')
		if (wsStart < 0 || wsEnd < 0 || wsEnd < wsStart)
			src += '\n// [swelte] ws-section anchors missing — harness template changed.\n'
		// Present: nothing to do (import + branches already in place).
	} else {
		// No room routes: drop the room branch head so the harness never
		// references `backend.*` (no import without the hub). The emit arm
		// becomes the first branch — byte-identical shape otherwise.
		const anchor =
			'\t// [swelte] room-mode\n\tif routes.swelte_sse_is_room(job.prefix) {\n\t\t// (room branch spliced here when hooks.roomSse)\n\t} else if routes.swelte_sse_is_emit(job.prefix) {'
		const emitHead = '\tif routes.swelte_sse_is_emit(job.prefix) {'
		if (src.includes(anchor)) src = src.replace(anchor, emitHead)
		else src += '\n// [swelte] room-mode anchor missing — harness template changed.\n'
		// No room/WS routes: the only caller of swelte_room_subscribe (the
		// room-mode `sub` closure + the WS `sub` closure) is stripped with
		// the WS section below, so drop the helper itself — V reports an
		// unused private fn as a notice and no attribute silences it
		// (probed @[unused]/@[used] on V 0.5.2). swelte_room_release stays:
		// the SSE produce/write defers still call it, so it never warns.
		const subStart = src.indexOf('// [swelte] room-subscribe-start\n')
		const subEnd = src.indexOf('// [swelte] room-subscribe-end')
		if (subStart >= 0 && subEnd > subStart) {
			src =
				src.slice(0, subStart) +
				'// [swelte] room-subscribe (stripped: no room/@[ws] routes, no callers)\n' +
				src.slice(subEnd + '// [swelte] room-subscribe-end'.length)
		} else {
			src += '\n// [swelte] room-subscribe anchors missing — harness template changed.\n'
		}
		// No room/WS routes: drop the whole WS section (handshake + pump
		// reference backend.* with no import). Dispatch is unaffected:
		// generated swelte_ws_route returns '' with no @[ws] routes.
		const wsStart = src.indexOf('// [swelte] ws-section\n')
		const wsEnd = src.indexOf('// [swelte] ws-section-end')
		if (wsStart >= 0 && wsEnd > wsStart) {
			const wsStub = [
				'// [swelte] ws-section (stripped: no room/@[ws] routes, no backend hub)',
				'struct SwelteWsJob {',
				'\tprefix    string',
				'\treq       routes.SwelteRequest',
				'\tpch       chan string',
				'\tinch      chan string',
				'\tdone      chan bool',
				'}',
				'',
				'fn swelte_serve_ws(mut ctx Ctx, _prefix string, _req routes.SwelteRequest) veb.Result {',
				'\tctx.res.set_status(.not_found)',
				'\treturn ctx.send_response_to_client(\'application/json\', \'{"error":"not found"}\')',
				'}',
				'',
			].join('\n')
			src = src.slice(0, wsStart) + wsStub + src.slice(wsEnd + '// [swelte] ws-section-end'.length)
		} else {
			src += '\n// [swelte] ws-section anchors missing — harness template changed.\n'
		}
	}
	const indent = (body: string): string =>
		body
			.split('\n')
			.map((l) => (l.trim() === '' ? '' : `\t${l}`))
			.join('\n')
	if (hooks?.startupBody !== undefined) {
		const anchor = '\t// [swelte] app-startup'
		const inject =
			'\t// [swelte] app-startup\n' +
			'\t// @[startup] (src/app.v) — once, before veb.run. Throw aborts boot.\n' +
			'\t(fn () ! {\n' +
			indent(hooks.startupBody) +
			"\n\t})() or {\n\t\tswelte_report(SwelteReport{phase: 'startup-error', status: 500, message: err.msg()})\n\t\teprintln('[swelte:startup] status=error')\n\t\texit(1)\n\t}"
		if (src.includes(anchor)) src = src.replace(anchor, inject)
		else src += '\n// @[startup] anchor missing — harness template changed.\n'
	}
	if (hooks?.rerouteBody !== undefined) {
		const anchor = 'path := if ctx.req.url.contains'
		const idx = src.indexOf(anchor)
		if (idx >= 0) {
			const lineEnd = src.indexOf('\n', idx)
			const inject =
				src.slice(0, lineEnd + 1) +
				'\t// @[reroute] (src/app.v) — host/path rewrite before dispatch.\n' +
				"\t// Returns rewritten path or '' for no-op. Must be pure + fast.\n" +
				'\t{\n' +
				"\t\thost_reroute := ctx.req.header.get_custom('Host') or { ctx.req.header.get(.host) or { '' } }\n" +
				'\t\trerouted := (fn (host string, path string) string {\n' +
				indent(indent(hooks.rerouteBody)) +
				'\n\t\t})(host_reroute, path)\n' +
				"\t\tif rerouted != '' { path = rerouted }\n" +
				'\t}'
			src = inject + src.slice(lineEnd + 1)
		} else {
			src += '\n// @[reroute] anchor missing — harness template changed.\n'
		}
	}
	if (hooks?.errorBody !== undefined) {
		const anchor = 'fn swelte_sanitize_error(message string, status int) string {'
		const inject =
			'// @[error] (src/app.v) — SvelteKit handleError lite: sanitize the\n' +
			'// throw message before it reaches the client (+error props / JSON).\n' +
			"// Return '' to keep the message, or a sanitized replacement.\n" +
			'fn swelte_sanitize_error(message string, status int) string {\n' +
			'\tsanitized := (fn (message string, status int) string {\n' +
			indent(indent(hooks.errorBody)) +
			'\n\t})(message, status)\n' +
			"\tif sanitized != '' { return sanitized }\n" +
			'\treturn message\n' +
			'}\n'
		const idx = src.indexOf(anchor)
		if (idx >= 0) {
			// Consume the template default body (through its closing brace):
			// the old code replaced only the anchor line and left
			// `\t_ = status\n\treturn message\n}` behind — invalid V.
			const bodyStart = idx + anchor.length
			let depth = 1
			let i = bodyStart
			for (; i < src.length && depth > 0; i++) {
				if (src[i] === '{') depth++
				else if (src[i] === '}') depth--
			}
			src = src.slice(0, idx) + inject + src.slice(i)
		} else src += `\n${inject}`
	}
	for (const frag of fragments ?? []) {
		if (frag.imports && src.includes('import veb')) {
			const existing = new Set(
				[...src.matchAll(/^import\s+(.+)$/gm)].map((match) => match[1].trim())
			)
			const imports = frag.imports
				.split('\n')
				.filter((line) => {
					const spec = line.match(/^\s*import\s+(.+)$/)?.[1].trim()
					if (!spec) return line.trim() !== ''
					if (existing.has(spec)) return false
					existing.add(spec)
					return true
				})
				.join('\n')
			if (imports) src = src.replace('import veb', `import veb\n${imports}`)
		}
		if (frag.main) {
			const anchor = 'fn main() {'
			if (src.includes(anchor)) src = src.replace(anchor, `${frag.main}\n${anchor}`)
			else src += `\n// [swelte] plugin main anchor missing — harness template changed.\n`
		}
		// Plugin jobs start only after app startup has initialized shared
		// dependencies. A failed startup must not execute these fragments.
		// mainInner runs registration-ordered (startup order); shutdown
		// fragments below run inside the shutdown hook in the order given —
		// the caller passes them reversed (LIFO: last started, first stopped).
		if (frag.mainInner) {
			const anchor = '\t// [swelte] background-start: app startup must finish before plugin jobs.'
			// Failure behavior: each plugin init runs in its own fallible block
			// AFTER @[startup] succeeded. A throw reports phase=startup-error,
			// aborts boot (exit 1) and skips later inits — earlier inits'
			// shutdown still runs via swelte_app_shutdown.
			const block =
				'\t// [swelte] plugin init (registration order; throw aborts boot, skips later inits)\n' +
				'\t(fn [mut app] () ! {\n' + // init fragments may read app (e.g. Plus cron spawn)
				indent(frag.mainInner) +
				'\n\t})() or {\n' +
				"\t\tswelte_report(SwelteReport{phase: 'startup-error', status: 500, message: err.msg()})\n" +
				"\t\teprintln('[swelte:startup] status=error')\n" +
				'\t\texit(1)\n\t}'
			if (src.includes(anchor)) src = src.replace(anchor, `${block}\n${anchor}`)
			else src += `\n// [swelte] plugin mainInner anchor missing — harness template changed.\n`
		}
		if ((frag as { shutdown?: string }).shutdown) {
			const raw = (frag as { shutdown?: string }).shutdown ?? ''
			const anchor = '\t// [swelte] shutdown-hook'
			// Failure behavior: each plugin cleanup runs in its own fallible
			// block (LIFO input reads top-down in the hook). ALL fragments run
			// even when one throws: each error is reported immediately and
			// recorded; the hook returns the FIRST error AFTER the rest
			// complete (swelte_run_shutdown then reports phase=shutdown-error).
			// Insert BEFORE the anchor and keep it for the next fragment. When
			// the app has its own @[shutdown] body the anchor is gone (replaced
			// above): append after the body instead.
			const needAcc = !src.includes('mut swelte_plug_first_err')
			const accDecl = needAcc ? "\tmut swelte_plug_first_err := ''\n" : ''
			const inject =
				'\t// [swelte] plugin shutdown (LIFO; all run, first error rethrown after)\n' +
				accDecl +
				'\t{\n' +
				'\t\t(fn () ! {\n' +
				indent(indent(raw)) +
				"\n\t\t})() or { if swelte_plug_first_err == '' { swelte_plug_first_err = err.msg() } swelte_report(SwelteReport{phase: 'shutdown-error', status: 500, message: err.msg()}) eprintln('[swelte:shutdown] status=error phase=hook') }\n" +
				'\t}' +
				`\n${anchor}`
			if (src.includes(anchor)) src = src.replace(anchor, inject)
			else if (hooks?.shutdownBody !== undefined && src.includes(hooks.shutdownBody)) {
				const appFrag = indent(indent(raw))
				const wrapped =
					'\t// [swelte] plugin shutdown (LIFO; all run, first error rethrown after)\n' +
					accDecl +
					'\t{\n' +
					'\t\t(fn () ! {\n' +
					appFrag +
					"\n\t\t})() or { if swelte_plug_first_err == '' { swelte_plug_first_err = err.msg() } swelte_report(SwelteReport{phase: 'shutdown-error', status: 500, message: err.msg()}) eprintln('[swelte:shutdown] status=error phase=hook') }\n" +
					'\t}'
				src = src.replace(hooks.shutdownBody, `${wrapped}\n${hooks.shutdownBody}`)
			} else src += `\n// [swelte] plugin shutdown anchor missing — harness template changed.\n`
		}
	}
	// §1: rethrow the first plugin-cleanup error AFTER all fragments ran.
	// The accumulator is declared by the first shutdown fragment above;
	// with no shutdown fragments this is a no-op (no accumulator present).
	if (src.includes('mut swelte_plug_first_err')) {
		const anchor = '\t// [swelte] shutdown-hook'
		const rethrow =
			"\tif swelte_plug_first_err != '' {\n" +
			"\t\tswelte_report(SwelteReport{phase: 'shutdown-error', status: 500, message: swelte_plug_first_err})\n" +
			"\t\teprintln('[swelte:shutdown] status=error phase=hook')\n" +
			'\t\treturn error(swelte_plug_first_err)\n' +
			'\t}\n' +
			`\t// [swelte] shutdown-hook`
		if (src.includes(anchor)) src = src.replace(anchor, rethrow)
	}
	return src
}

/** Render the client entry: `templates/client/main.ts` verbatim (its
 *  `./routes.js` import already targets the `.swelte/` sibling) plus
 *  user-owned setup pulled in by the generated entry (inverted wiring):
 *  when `<root>/src/app.ts` exists it is imported for side effects
 *  (as `../src/app.js` — `.js` specifier so `tsc` stays clean without
 *  `allowImportingTsExtensions`). When `<root>/src/app.css` exists it
 *  is imported too. Missing files emit a comment line instead, so the
 *  entry never throws when the hooks are absent. */
export function renderClientEntry(root: string, fromUrl: string): string {
	const file = join(templatesDir(fromUrl), 'client', 'main.ts')
	const src = readFileSync(file, 'utf8')
	const lines: string[] = []
	if (existsSync(join(resolve(root), 'src', 'app.ts'))) lines.push(`import '../src/app.js'`)
	else lines.push(`// Optional user hook: create src/app.ts for app-level setup.`)
	if (existsSync(join(resolve(root), 'src', 'app.css'))) lines.push(`import '../src/app.css'`)
	return `${lines.join('\n')}\n${src}`
}

/** Declaration bundle for the `$app/*` compat stubs (single source of
 * truth — `generate()` writes it to every `.swelte/app/*.d.ts`). */
export function renderAppDts(): string {
	return `// Auto-generated by swelte. Do not edit.
import type { SwelteStore, SweltePageState, SwelteNavigatingState } from '@swelte/core'
export declare const page: SwelteStore<SweltePageState>
export declare const navigating: SwelteStore<SwelteNavigatingState | null>
export declare const updated: SwelteStore<boolean>
export declare function goto(url: string, opts?: unknown): Promise<void>
export declare function preloadData(url: string): Promise<unknown>
export declare function invalidate(tag: string | URL): Promise<void>
export declare function invalidateAll(): Promise<void>
export declare function preloadCode(url: string): Promise<unknown>
export declare function pushState(url: string, state?: unknown): Promise<void>
export declare function replaceState(url: string, state?: unknown): Promise<void>
export declare function captureSnapshot(fn: unknown): () => void
export declare function restoreSnapshot(fn: unknown): () => void
export declare function beforeNavigate(fn: unknown): () => void
export declare function afterNavigate(fn: unknown): () => void
export declare function onNavigate(fn: unknown): () => void
export declare function checkUpdated(): Promise<boolean>
export declare function handleFetch(fn: unknown): () => void
export declare function swelteError(status: number, message: string): unknown
export declare function isRedirect(e: unknown): boolean
`
}
