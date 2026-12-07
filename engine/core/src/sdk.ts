// Swelte client runtime. The only user API is importing
// `.v` files (codegen calls __swelteFetch / __swelteWasmCall).

export type ArgValue =
	| string
	| number
	| boolean
	| File
	| Blob
	| Array<string | number | boolean | File | Blob>
export type Args = Record<string, ArgValue>

export interface SwelteErrorShape {
	error: string
	fn?: string
	path?: string
	available?: string[]
	hint?: string
	[key: string]: unknown
}

export class SwelteRpcError extends Error {
	status: number
	body: SwelteErrorShape | null
	base: string
	fn: string

	constructor(
		base: string,
		fn: string,
		status: number,
		body: SwelteErrorShape | null,
		raw: string
	) {
		const avail = body?.available?.length ? ` — available: ${body.available.join(', ')}` : ''
		const hint = body?.hint ? ` — ${body.hint}` : ''
		super(
			`swelte: "${fn}" on ${base} failed (HTTP ${status}): ${body?.error ?? raw}${avail}${hint}`
		)
		this.name = 'SwelteRpcError'
		this.status = status
		this.body = body
		this.base = base
		this.fn = fn
	}
}

// Client-side mirror of the V `SwelteResponse` envelope (see `openspec/specs/type-projection/reference.md`).
// Verbs returning `SwelteResponse` (or the `(int, string)` sugar, which
// projects to the same `tsret`) resolve this envelope — NOT the decoded
// body: `{ status, headers, cookies, body }`, where `body` is the raw text
// for JSON/text responses and a `Blob` otherwise. Value verbs (plain
// `string`/struct/`[]u8` returns) keep the old behavior: the decoded body
// directly (`json()` / `text()` / `blob()` by content-type).
export interface SwelteCookie {
	name: string
	value: string
	path?: string
	max_age?: number
	expires?: string
	domain?: string
	secure?: boolean
	http_only?: boolean
	same_site?: string
}
export interface SwelteResponse {
	status: number
	headers: Record<string, string>
	cookies: SwelteCookie[]
	body: string | Blob
	body_bytes?: Uint8Array
	is_bytes: boolean
}

async function decodeEnvelope(res: Response): Promise<SwelteResponse> {
	const ct = (res.headers.get('content-type') ?? '').toLowerCase()
	const headers: Record<string, string> = {}
	res.headers.forEach((v, k) => {
		headers[k] = v
	})
	// Mirror decodeBody's content-type branches, but keep the envelope:
	// text for JSON/text (never res.json() — the caller parses), Blob for
	// binary. Set-Cookie is never visible to fetch — cookies stays [].
	if (ct.startsWith('text/') || ct.includes('json') || ct === '') {
		return { status: res.status, headers, cookies: [], body: await res.text(), is_bytes: false }
	}
	return { status: res.status, headers, cookies: [], body: await res.blob(), is_bytes: true }
}

async function throwForStatus(base: string, fn: string, res: Response): Promise<never> {
	let raw = ''
	let body: SwelteErrorShape | null = null
	try {
		raw = await res.text()
	} catch {
		/* ignore */
	}
	try {
		body = JSON.parse(raw) as SwelteErrorShape
	} catch {
		/* not JSON */
	}
	// HTML shell instead of JSON (preview served dist/index.html for an RPC
	// GET): surface a hint instead of a bare `Unexpected token <` downstream.
	if (!body && /^\s*<!doctype html|^\s*<html/i.test(raw)) {
		throw new SwelteRpcError(
			base,
			fn,
			res.status,
			{
				error: 'got HTML shell instead of JSON (route served dist/index.html)',
			} as SwelteErrorShape,
			raw.slice(0, 200)
		)
	}
	throw new SwelteRpcError(base, fn, res.status, body, raw)
}

function encodeQuery(args: object): string {
	const params = new URLSearchParams()
	for (const [k, v] of Object.entries((args ?? {}) as Record<string, unknown>)) {
		if (v === undefined || v === null) continue
		params.set(k, typeof v === 'string' ? v : JSON.stringify(v))
	}
	const s = params.toString()
	return s ? `?${s}` : ''
}

async function decodeBody<TResult>(_base: string, _fn: string, res: Response): Promise<TResult> {
	const ct = (res.headers.get('content-type') ?? '').toLowerCase()
	if (ct.includes('application/json') || ct === '') return res.json()
	if (ct.startsWith('text/') || ct.includes('json')) return (await res.text()) as unknown as TResult
	return (await res.blob()) as unknown as TResult
}

// P0 item 5: `handleFetch` lite (SvelteKit `handleFetch` client twin).
// Register interceptors that see/rewrite every stub fetch (`postJson` /
// `getVerb` / `postForm` / SSE / file uploads). Each hook receives the
// resolved `{ base, fn, kind, args, qualifier }` + the `RequestInit`
// about to be sent, and returns a (possibly rewritten) `RequestInit`
// — or nothing to keep it. Runs registration order; first throw wins
// (surfaced as the stub error). `clearFetchHooks()` removes all (tests).
export interface SwelteFetchHookArgs {
	base: string
	fn: string
	kind: 'rpc' | 'get' | 'post' | 'put' | 'delete' | 'patch' | 'sse'
	args: object
	qualifier: string
	init: RequestInit
}
export type SwelteFetchHook = (
	args: SwelteFetchHookArgs
) => RequestInit | void | Promise<RequestInit | void>
const swelteFetchHooks: SwelteFetchHook[] = []
export function handleFetch(hook: SwelteFetchHook): () => void {
	swelteFetchHooks.push(hook)
	return () => {
		const i = swelteFetchHooks.indexOf(hook)
		if (i >= 0) swelteFetchHooks.splice(i, 1)
	}
}
export function clearFetchHooks(): void {
	swelteFetchHooks.length = 0
}
async function swelteRunFetchHooks(
	base: string,
	fn: string,
	kind: SwelteFetchHookArgs['kind'],
	args: object,
	qualifier: string,
	init: RequestInit
): Promise<RequestInit> {
	let cur = init
	for (const hook of [...swelteFetchHooks]) {
		const out = await hook({ base, fn, kind, args, qualifier, init: cur })
		if (out !== undefined && out !== null) cur = out
	}
	return cur
}

async function postJson<TResult>(
	base: string,
	fn: string,
	args: object,
	envelope = false
): Promise<TResult> {
	const init = await swelteRunFetchHooks(base, fn, 'rpc', args, '', {
		method: 'POST',
		headers: { 'content-type': 'application/json', accept: 'application/json' },
		body: JSON.stringify({ fn, args: args ?? {} }),
	})
	const res = await fetch(base, init)
	if (!res.ok) return throwForStatus(base, fn, res)
	if (envelope) return (await decodeEnvelope(res)) as unknown as TResult
	return decodeBody<TResult>(base, fn, res)
}

function swelteQualifierQuery(qualifier: string): string {
	return qualifier
		? qualifier.startsWith('/')
			? `?/${encodeURIComponent(qualifier.slice(1))}`
			: `?q=${encodeURIComponent(qualifier)}`
		: ''
}

async function getVerb<TResult>(
	base: string,
	fn: string,
	method: string,
	qualifier: string,
	args: object,
	envelope = false
): Promise<TResult> {
	const q = swelteQualifierQuery(qualifier)
	const init = await swelteRunFetchHooks(
		base,
		fn,
		method.toLowerCase() as SwelteFetchHookArgs['kind'],
		args,
		qualifier,
		{
			method,
			headers: { accept: 'application/json' },
		}
	)
	const res = await fetch(
		`${base}${q}${encodeQuery(args ?? {}).replace(/^\?/, q ? '&' : '?')}`,
		init
	)
	if (!res.ok) return throwForStatus(base, fn, res)
	if (envelope) return (await decodeEnvelope(res)) as unknown as TResult
	return decodeBody<TResult>(base, fn, res)
}

async function postForm<TResult>(
	base: string,
	fn: string,
	method: string,
	qualifier: string,
	args: object,
	envelope = false
): Promise<TResult> {
	const q = swelteQualifierQuery(qualifier)
	// §13 uploads: File/Blob values go multipart (browser sets the boundary);
	// plain values stay urlencoded. Server reads filenames from req.files.
	const entries = Object.entries((args ?? {}) as Record<string, unknown>)
	const hasFile = entries.some(
		([, v]) =>
			v instanceof File ||
			v instanceof Blob ||
			(Array.isArray(v) && v.some((x) => x instanceof File || x instanceof Blob))
	)
	if (hasFile) {
		const fd = new FormData()
		for (const [k, v] of entries) {
			if (v === undefined || v === null) continue
			if (Array.isArray(v)) {
				for (const x of v) fd.append(k, x instanceof File || x instanceof Blob ? x : String(x))
			} else
				fd.append(
					k,
					v instanceof File || v instanceof Blob ? v : typeof v === 'string' ? v : JSON.stringify(v)
				)
		}
		const res = await fetch(
			`${base}${q}`,
			await swelteRunFetchHooks(base, fn, 'post', args, qualifier, {
				method,
				headers: { accept: 'application/json' },
				body: fd,
			})
		)
		if (!res.ok) return throwForStatus(base, fn, res)
		if (envelope) return (await decodeEnvelope(res)) as unknown as TResult
		return res.json()
	}
	const params = new URLSearchParams()
	for (const [k, v] of entries) {
		if (v === undefined || v === null) continue
		params.set(k, typeof v === 'string' ? v : JSON.stringify(v))
	}
	const res = await fetch(
		`${base}${q}`,
		await swelteRunFetchHooks(base, fn, 'post', args, qualifier, {
			method,
			headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
			body: params.toString(),
		})
	)
	if (!res.ok) return throwForStatus(base, fn, res)
	if (envelope) return (await decodeEnvelope(res)) as unknown as TResult
	return decodeBody<TResult>(base, fn, res)
}

/**
 * Internal fetch for code-generated `#routes/*.v` stubs (spec v-imports.md §4).
 * kind 'rpc' → POST JSON `{fn,args}`; verbs → method + `?q` qualifier for
 * non-default handlers (GET query / form POST). Content-Type decides the
 * server branch: JSON → rpc, form → verb dispatch.
 * Not user API — import the `.v` file instead.
 */
export async function __swelteFetch<TResult>(
	base: string,
	fn: string,
	kind: 'rpc' | 'get' | 'post' | 'put' | 'delete' | 'patch',
	args: object = {},
	qualifier = '',
	envelope = false
): Promise<TResult> {
	if (kind === 'rpc') return postJson<TResult>(base, fn, args, envelope)
	if (kind === 'get' || kind === 'put' || kind === 'delete' || kind === 'patch') {
		return getVerb<TResult>(base, fn, kind.toUpperCase(), qualifier, args, envelope)
	}
	return postForm<TResult>(base, fn, 'POST', qualifier, args, envelope)
}

/**
 * Internal URL builder for code-generated `@[ws]` stubs (future.md #3).
 * Same route + query interpolation as fetch stubs, but returns the
 * `ws(s)://` URL — the browser opens a native WebSocket itself
 * (`new WebSocket(url)`). Not user API — import the `.v` file instead.
 */
export function __swelteWsUrl(base: string, _fn: string, args: object = {}): string {
	const path = `${base}${encodeQuery(args ?? {})}`
	if (typeof location !== 'undefined') {
		const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
		return `${proto}//${location.host}${path}`
	}
	return path
}

/**
 * Internal SSE reader for code-generated `@[sse]` stubs (roadmap §14,
 * veb streaming). GETs `base` with `Accept: text/event-stream` and
 * yields each `data:` frame as it arrives (true incremental flush —
 * the server `send_message`s per event). `swelte:close` ends the
 * stream. Non-2xx throws SwelteRpcError via throwForStatus (JSON).
 * Not user API — import the `.v` file instead.
 */
export async function* __swelteStream(
	base: string,
	fn: string,
	args: object = {},
	qualifier = '',
	opts: { signal?: AbortSignal; lastEventId?: string } = {}
): AsyncGenerator<string, void, void> {
	const q = swelteQualifierQuery(qualifier)
	const url = `${base}${q}${encodeQuery(args ?? {}).replace(/^\?/, q ? '&' : '?')}`
	const headers: Record<string, string> = { accept: 'text/event-stream' }
	if (opts.lastEventId) headers['last-event-id'] = opts.lastEventId
	const init = await swelteRunFetchHooks(base, fn, 'sse', args, qualifier, {
		headers,
		signal: opts.signal,
	})
	const res = await fetch(url, init)
	if (!res.ok) return throwForStatus(base, fn, res)
	if (!res.body) return
	const reader = res.body.getReader()
	const dec = new TextDecoder()
	let buf = ''
	for (;;) {
		const { done, value } = await reader.read()
		if (value) buf += dec.decode(value, { stream: !done })
		for (;;) {
			const idx = buf.indexOf('\n\n')
			if (idx < 0) break
			const frame = buf.slice(0, idx)
			buf = buf.slice(idx + 2)
			let data = ''
			for (const line of frame.replace(/\r\n/g, '\n').split('\n')) {
				if (line.startsWith('data:')) data += (data ? '\n' : '') + line.slice(5).replace(/^ /, '')
			}
			if (data === 'swelte:close') return
			if (data !== '') yield data
		}
		if (done) {
			const tail = buf.trim()
			if (tail.startsWith('data:')) {
				const data = tail.slice(5).replace(/^ /, '')
				if (data !== '' && data !== 'swelte:close') yield data
			}
			return
		}
	}
}

// Dev fallback registry for `#lib/*.v` when a WASM artifact is missing
// (uncompiled file, pruned module). Keyed by bare fn name. Production
// WASM modules bypass the registry entirely.
type LibHandler = (args: Record<string, unknown>) => unknown | Promise<unknown>
const libFallbacks = new Map<string, LibHandler>()

export function __registerLibFallback(fn: string, handler: LibHandler): void {
	libFallbacks.set(fn, handler)
}

function strArg(args: Record<string, unknown>, key: string): string {
	const v = args[key]
	return typeof v === 'string' ? v : String(v ?? '')
}

// Built-in dev fallback: hash_string mirrors src/lib/**/*.v so pages
// render before the frontend Emscripten bundle loads (dev generate() compiles async-safe).
__registerLibFallback('hash_string', (args) => `hash(${strArg(args, 'input')})`)

type WasmParam = { name: string; kind: 'string' | 'int' | 'bool' | 'unsupported'; vtype: string }
type WasmExports = {
	memory: WebAssembly.Memory
	swelte_alloc: (n: number) => number
	[k: string]: WebAssembly.ExportValue
}
const wasmInstances = new Map<string, Promise<WasmExports>>()

type EmscriptenModule = {
	HEAPU8: Uint8Array
	_malloc: (n: number) => number
	_free: (p: number) => void
	_swelte_alloc: (n: number) => number
	__vinit: (argc: number, argv: number) => void
	[key: string]: unknown
}
const emscriptenInstances = new Map<string, Promise<EmscriptenModule>>()

async function loadEmscripten(wasmUrl: string, moduleUrl: string): Promise<EmscriptenModule> {
	let pending = emscriptenInstances.get(wasmUrl)
	if (!pending) {
		pending = (async () => {
			const imported = (await import(/* @vite-ignore */ moduleUrl)) as {
				default: (options: { locateFile: (path: string) => string }) => Promise<EmscriptenModule>
			}
			const ex = await imported.default({
				locateFile: (path) => (path.endsWith('.wasm') ? wasmUrl : path),
			})
			ex.__vinit(0, 0)
			return ex
		})()
		emscriptenInstances.set(wasmUrl, pending)
		void pending.catch(() => {
			if (emscriptenInstances.get(wasmUrl) === pending) emscriptenInstances.delete(wasmUrl)
		})
	}
	return pending
}

async function callEmscripten<TResult>(
	wasmUrl: string,
	moduleUrl: string,
	fn: string,
	args: object,
	params: WasmParam[],
	retKind: 'string' | 'int' | 'bool' | 'void' | 'unsupported'
): Promise<TResult> {
	const bare = fn.includes('.') ? (fn.split('.').pop() as string) : fn
	let ex: EmscriptenModule
	try {
		ex = await loadEmscripten(wasmUrl, moduleUrl)
	} catch (error) {
		const fallback = libFallbacks.get(bare)
		if (fallback) return fallback((args ?? {}) as Record<string, unknown>) as TResult
		throw new SwelteRpcError(
			wasmUrl,
			bare,
			0,
			{
				error: error instanceof Error ? error.message : String(error),
				kind: 'load',
				fn: bare,
				path: wasmUrl,
			},
			''
		)
	}
	const target = ex[`_${bare}`]
	if (typeof target !== 'function') {
		const fallback = libFallbacks.get(bare)
		if (fallback) return fallback((args ?? {}) as Record<string, unknown>) as TResult
		throw new SwelteRpcError(
			wasmUrl,
			bare,
			0,
			{ error: 'unknown fn', kind: 'export', fn: bare, path: wasmUrl },
			''
		)
	}
	const call = target as (...argv: number[]) => number | undefined
	const descriptors: number[] = []
	const argBytes: number[] = []
	let rp = 0
	const view = () => new DataView(ex.HEAPU8.buffer)
	try {
		const argv: number[] = []
		if (retKind === 'string') {
			rp = ex._malloc(12)
			if (!rp) throw new Error('return descriptor allocation failed')
			new Uint8Array(ex.HEAPU8.buffer, rp, 12).fill(0)
			argv.push(rp)
		}
		const enc = new TextEncoder()
		for (const p of params) {
			const value = (args as Record<string, unknown>)[p.name]
			if (p.kind === 'string') {
				const bytes = enc.encode(typeof value === 'string' ? value : String(value ?? ''))
				argBytes.push(bytes.length)
				const data = ex._swelte_alloc(bytes.length || 1) // GC-owned; V may retain it.
				if (!data) throw new Error('input allocation failed')
				ex.HEAPU8.set(bytes, data)
				const descriptor = ex._malloc(12) // JS-owned, freed after the call.
				if (!descriptor) throw new Error('input descriptor allocation failed')
				descriptors.push(descriptor)
				view().setUint32(descriptor, data, true)
				view().setInt32(descriptor + 4, bytes.length, true)
				view().setInt32(descriptor + 8, 0, true)
				argv.push(descriptor)
			} else if (p.kind === 'int') argv.push(Number(value ?? 0) | 0)
			else if (p.kind === 'bool') argv.push(value ? 1 : 0)
			else throw new Error(`unsupported param ${p.name}: ${p.vtype}`)
		}
		const raw = call(...argv)
		if (retKind === 'string') {
			const ptr = view().getUint32(rp, true)
			const len = view().getInt32(rp + 4, true)
			if (len < 0 || ptr + len > ex.HEAPU8.byteLength || (len > 0 && ptr === 0))
				throw new Error(`bad string return (ptr=${ptr} len=${len})`)
			return new TextDecoder().decode(ex.HEAPU8.subarray(ptr, ptr + len)) as TResult
		}
		if (retKind === 'bool') return Boolean(raw) as TResult
		if (retKind === 'int') return (typeof raw === 'number' ? raw | 0 : 0) as TResult
		if (retKind === 'void') return undefined as TResult
		throw new Error(`unsupported return kind for ${bare}`)
	} catch (error) {
		if (error instanceof SwelteRpcError) throw error
		const message = error instanceof Error ? error.message : String(error)
		const kind = /out of memory|allocation failed/i.test(message)
			? 'oom'
			: error instanceof WebAssembly.RuntimeError
				? 'trap'
				: 'abi'
		throw new SwelteRpcError(
			wasmUrl,
			bare,
			0,
			{
				error: message,
				kind,
				fn: bare,
				path: wasmUrl,
				pages: ex.HEAPU8.byteLength / 65536,
				argBytes,
			},
			''
		)
	} finally {
		for (const ptr of descriptors) ex._free(ptr)
		if (rp) ex._free(rp)
	}
}

function wasmEnv(memory: () => WebAssembly.Memory | undefined): WebAssembly.Imports {
	return {
		env: {
			__panic_abort: (ptr: number, len: number) => {
				const mem = memory()
				const msg = mem
					? new TextDecoder().decode(new Uint8Array(mem.buffer, ptr, len))
					: 'wasm panic'
				throw new Error(msg)
			},
			__writeln: () => {
				/* V println inside wasm — drop (no console spam) */
			},
		},
	}
}

async function loadWasm(url: string): Promise<WasmExports> {
	let inst = wasmInstances.get(url)
	if (!inst) {
		inst = (async () => {
			let mem: WebAssembly.Memory | undefined
			const res = await fetch(url)
			if (!res.ok) throw new Error(`WASM fetch ${url}: HTTP ${res.status}`)
			const { instance } = await WebAssembly.instantiateStreaming(
				res,
				wasmEnv(() => mem)
			)
			mem = instance.exports.memory as WebAssembly.Memory
			if (!mem || typeof (instance.exports.swelte_alloc as unknown) !== 'function') {
				throw new Error(`WASM ${url}: missing memory/swelte_alloc exports`)
			}
			return instance.exports as unknown as WasmExports
		})()
		wasmInstances.set(url, inst)
	}
	return inst
}

/**
 * Internal WASM caller for code-generated `#lib/*.v` stubs
 * (spec v-imports.md §4). Proven ABI (V 0.5.2, C backend `-os wasm32_emscripten -gc boehm` + Emscripten):
 * numerics are i32 params/returns; strings marshal as `{data ptr, len
 * i32}` structs — params as ONE i32 pointer to the struct, returns via
 * a caller-allocated hidden out-pointer passed FIRST (`fn(rp, ...args)`
 * → `undefined`, result read from `rp`). `!T`/`?T` cannot compile on
 * the wasm backend (rejected at build); a wasm trap surfaces here as
 * SwelteRpcError(status 0).
 */
export async function __swelteWasmCall<TResult>(
	wasmUrl: string,
	fn: string,
	args: object = {},
	params: WasmParam[] = [],
	retKind: 'string' | 'int' | 'bool' | 'void' | 'unsupported' = 'unsupported',
	moduleUrl?: string
): Promise<TResult> {
	if (moduleUrl) return callEmscripten<TResult>(wasmUrl, moduleUrl, fn, args, params, retKind)
	const bare = fn.includes('.') ? (fn.split('.').pop() as string) : fn
	const fallback = libFallbacks.get(bare)
	const fail = (detail: string): TResult => {
		throw new SwelteRpcError(wasmUrl, bare, 0, { error: detail, fn: bare, path: wasmUrl }, '')
	}
	try {
		const ex = await loadWasm(wasmUrl)
		const target = ex[fn] ?? ex[bare]
		if (typeof target !== 'function') {
			if (fallback)
				return Promise.resolve(fallback((args ?? {}) as Record<string, unknown>) as TResult)
			const available = Object.keys(ex).filter((k) => k !== 'memory' && k !== 'swelte_alloc')
			throw new SwelteRpcError(
				wasmUrl,
				bare,
				0,
				{ error: 'unknown fn', fn: bare, path: wasmUrl, available },
				''
			)
		}
		const call = target as (...a: number[]) => number | undefined
		const mem = () => new Uint8Array(ex.memory.buffer)
		const dv = () => new DataView(ex.memory.buffer)
		const enc = new TextEncoder()
		const dec = new TextDecoder()
		const allocStr = (s: string): number => {
			const b = enc.encode(s)
			const dp = ex.swelte_alloc(b.length || 1)
			mem().set(b, dp)
			const sp = ex.swelte_alloc(8)
			dv().setInt32(sp, dp, true)
			dv().setInt32(sp + 4, b.length, true)
			return sp
		}
		const argv: number[] = []
		let rp = 0
		if (retKind === 'string') {
			rp = ex.swelte_alloc(8)
			dv().setInt32(rp, 0, true)
			dv().setInt32(rp + 4, 0, true)
			argv.push(rp)
		}
		for (const p of params) {
			const v = (args as Record<string, unknown>)[p.name]
			if (p.kind === 'string') argv.push(allocStr(typeof v === 'string' ? v : String(v ?? '')))
			else if (p.kind === 'int') argv.push(Number(v ?? 0) | 0)
			else if (p.kind === 'bool') argv.push(v ? 1 : 0)
			else return fail(`unsupported param ${p.name}: ${p.vtype}`)
		}
		const raw = call(...argv)
		if (retKind === 'string') {
			const rop = dv().getInt32(rp, true)
			const rol = dv().getInt32(rp + 4, true)
			if (rop <= 0 || rol < 0 || rol > 16 * 1024 * 1024)
				return fail(`bad string return (ptr=${rop} len=${rol})`)
			return dec.decode(new Uint8Array(ex.memory.buffer, rop, rol)) as TResult
		}
		if (retKind === 'bool') return Boolean(raw) as TResult
		if (retKind === 'int') return (typeof raw === 'number' ? raw | 0 : 0) as TResult
		if (retKind === 'void') return undefined as TResult
		return fail(`unsupported return kind for ${bare}`)
	} catch (e) {
		if (e instanceof SwelteRpcError) throw e
		const bare2 = fn.includes('.') ? (fn.split('.').pop() as string) : fn
		const fb = libFallbacks.get(bare2)
		if (fb) return Promise.resolve(fb((args ?? {}) as Record<string, unknown>) as TResult)
		throw new SwelteRpcError(
			wasmUrl,
			bare2,
			0,
			{
				error: e instanceof Error ? e.message : String(e),
				fn: bare2,
				path: wasmUrl,
				available: [],
			},
			''
		)
	}
}

// Pre-SSR `+error` contract (spec ssr.md §1b): page shells are public,
// page data is guarded. A `load()`-time 4xx/5xx renders the global
// `+error.svelte` ({ status, message }) client-side today; SSR renders
// the same component server-side later. Action-time failures (button
// POSTs) stay inline — only page-data loads route here.
export interface SweltePageError {
	status: number
	message: string
}

export type SwelteLoadResult<T> =
	| { data: T; error?: undefined }
	| { data?: undefined; error: SweltePageError }

/**
 * Page-data loader: runs a `.v` stub, maps any `SwelteRpcError` (or
 * unexpected throw) to `{ error: { status, message } }` for the global
 * `+error` view. Non-`SwelteRpcError` throws surface as status 500.
 * Use for `load()`-time fetches only — form/action errors stay inline.
 */
export async function loadPage<T>(fn: () => Promise<T>): Promise<SwelteLoadResult<T>> {
	try {
		return { data: await fn() }
	} catch (e) {
		if (e instanceof SwelteRpcError) return { error: { status: e.status, message: e.message } }
		return { error: { status: 500, message: String(e) } }
	}
}

/** True when a load result is the error branch (narrows `SwelteLoadResult`). */
export function isPageError<T>(r: SwelteLoadResult<T>): r is { error: SweltePageError } {
	return (r as { error?: unknown }).error !== undefined
}

/** True when a load result is the data branch (narrows `SwelteLoadResult`). */
export function isPageData<T>(r: SwelteLoadResult<T>): r is { data: T } {
	return (r as { error?: unknown }).error === undefined
}

// §1.2 depends/invalidate + §1.4 client-router navigation stores.
// Pure-TS client state (no V side, no SSR): tracks the current page,
// navigation status, and per-route load cache tags.

export interface SweltePageState {
	routeInfo?: { id: string | null; pattern: string | null }
	status?: number
	url: string
	params: Record<string, string>
	route: string | null
	data?: unknown
	error?: SweltePageError
	form?: unknown
	/** Shallow-routing state (SvelteKit `page.state` lite): set via
	 * `pushState(url, { page-state })` / `replaceState(url, { page-state })`,
	 * survives history traversal, never sent to the server. */
	state?: Record<string, unknown>
}

export interface SwelteReactivePage {
	readonly url: URL
	readonly route: { id: string | null; pattern: string | null }
	readonly params: Record<string, string>
	readonly data: Record<string, unknown>
	readonly form: unknown
	readonly status: number
	readonly error: SweltePageError | null
	readonly state: Record<string, unknown>
}

export interface SwelteNavigatingState {
	from: string | null
	to: string | null
}

export type SwelteBeforeNavigate = (nav: {
	from: SweltePageState | null
	to: string
	cancel: () => void
}) => void | Promise<void>
export type SwelteAfterNavigate = (nav: {
	from: string | null
	to: SweltePageState
}) => void | Promise<void>

export interface SwelteStore<T> {
	subscribe: (fn: (v: T) => void) => () => void
	set: (v: T) => void
	get: () => T
}

type Listener<T> = (v: T) => void

function swelteStore<T>(initial: T): {
	subscribe: (fn: Listener<T>) => () => void
	set: (v: T) => void
	get: () => T
} {
	let cur = initial
	const subs = new Set<Listener<T>>()
	return {
		subscribe: (fn) => {
			subs.add(fn)
			fn(cur)
			return () => {
				subs.delete(fn)
			}
		},
		set: (v) => {
			cur = v
			for (const fn of [...subs]) fn(cur)
		},
		get: () => cur,
	}
}

export const page: SwelteStore<SweltePageState> = swelteStore<SweltePageState>({
	url: typeof location !== 'undefined' ? location.pathname : '/',
	params: {},
	route: null,
})

export const navigating: SwelteStore<SwelteNavigatingState | null> =
	swelteStore<SwelteNavigatingState | null>(null)

export const updated: SwelteStore<boolean> = swelteStore<boolean>(false)

// P0 item 4: version polling (SvelteKit `updated` lite). The V binary
// stamps `X-Swelte-Version` on every response (config `version` or
// package.json). `checkUpdated()` fetches `/` HEAD (same-origin, no
// body) and flips `updated` to true when the header differs from the
// boot-time stamp. Poll manually (`setInterval(checkUpdated, 30_000)`)
// or call once after navigation. No-ops outside the browser / when
// the server omits the header (older binaries).
let swelteBootVersion: string | null | undefined
async function swelteCurrentVersion(): Promise<string | null> {
	try {
		const res = await fetch('/', { method: 'HEAD' })
		return res.headers.get('x-swelte-version')
	} catch {
		return null
	}
}
export async function checkUpdated(): Promise<boolean> {
	if (typeof fetch === 'undefined') return updated.get()
	if (swelteBootVersion === undefined) {
		try {
			swelteBootVersion =
				(document.querySelector('meta[name="swelte-version"]') as HTMLMetaElement | null)
					?.content ?? (await swelteCurrentVersion())
		} catch {
			swelteBootVersion = null
		}
		if (swelteBootVersion == null) return false
	}
	const cur = await swelteCurrentVersion()
	if (cur === null) return updated.get()
	const changed = cur !== swelteBootVersion
	if (changed) updated.set(true)
	return changed
}

const beforeNav: SwelteBeforeNavigate[] = []
const afterNav: SwelteAfterNavigate[] = []

export function beforeNavigate(fn: SwelteBeforeNavigate): () => void {
	beforeNav.push(fn)
	return () => {
		const i = beforeNav.indexOf(fn)
		if (i >= 0) beforeNav.splice(i, 1)
	}
}

export function afterNavigate(fn: SwelteAfterNavigate): () => void {
	afterNav.push(fn)
	return () => {
		const i = afterNav.indexOf(fn)
		if (i >= 0) afterNav.splice(i, 1)
	}
}

export function onNavigate(fn: SwelteAfterNavigate): () => void {
	return afterNavigate(fn)
}

// section 1.4 navigation: thin async wrappers delegating to the
// generated routes.js router at call time (no import cycle: sdk never
// imports generated code; entry-main wires the bridge). Outside the
// browser (SSR/Node) they reject with a clear error.
function __routerFn(name: string): ((...a: unknown[]) => Promise<unknown>) | null {
	try {
		const g = globalThis as unknown as Record<string, Record<string, unknown>>
		const mod = (g.__swelteRoutes ?? g.__swelteRouter) as unknown as
			| Record<string, unknown>
			| undefined
		const fn = mod?.[name]
		return typeof fn === 'function' ? (fn as (...a: unknown[]) => Promise<unknown>) : null
	} catch {
		return null
	}
}
export async function goto(
	url: string | URL,
	opts: { replaceState?: boolean; noPreload?: boolean } = {}
): Promise<void> {
	const fn = __routerFn('goto')
	if (!fn) throw new Error('swelte: goto() needs the client router (browser + entry-main boot)')
	await fn(url, opts)
}
export async function preloadData(url: string | URL): Promise<{
	route: string
	params: Record<string, string>
	data: unknown
	status: number
} | null> {
	const fn = __routerFn('preloadData')
	if (!fn)
		throw new Error('swelte: preloadData() needs the client router (browser + entry-main boot)')
	return (await fn(url)) as {
		route: string
		params: Record<string, string>
		data: unknown
		status: number
	} | null
}
export async function pushState(
	url: string | URL,
	state: Record<string, unknown> = {}
): Promise<void> {
	const fn = __routerFn('pushState')
	if (!fn)
		throw new Error('swelte: pushState() needs the client router (browser + entry-main boot)')
	await fn(url, state)
}

/** Shallow replace (SvelteKit `replaceState` lite): swaps the current
 * history entry without navigation or load re-run. `state` may carry
 * `page-state` (surfaced on `page.state`, survives popstate); anything
 * else rides the raw history entry untouched. */
export async function replaceState(
	url: string | URL,
	state: Record<string, unknown> = {}
): Promise<void> {
	const fn = __routerFn('replaceState')
	if (!fn)
		throw new Error('swelte: replaceState() needs the client router (browser + entry-main boot)')
	await fn(url, state)
}

/** `preloadCode` (SvelteKit lite): warm the route's JS chunk(s) without
 * fetching data or touching the DOM. Resolves the lazy chunk loaders for
 * the route (layout + page share one round-trip via the comp cache);
 * static / eager routes resolve to a no-op `{ route, params, cached }`.
 * Pair with `preloadData` for the full SvelteKit `preloadData+preloadCode`
 * hover-prefetch. */
export async function preloadCode(url: string | URL): Promise<{
	route: string
	params: Record<string, string>
	cached: boolean
} | null> {
	const fn = __routerFn('preloadCode')
	if (!fn)
		throw new Error('swelte: preloadCode() needs the client router (browser + entry-main boot)')
	return (await fn(url)) as {
		route: string
		params: Record<string, string>
		cached: boolean
	} | null
}

/** Snapshot capture/restore hook (SvelteKit `export const snapshot` lite,
 * manual form). `captureSnapshot()` runs every registered capturer
 * (last-registered wins per key, merged shallow); `restoreSnapshot(snap)`
 * replays them. The client router captures on `goto`/`__navigateTo` and
 * restores on `popstate` traversal when the history entry carries one —
 * components opt in without a compiler transform:
 *
 *   const off = captureSnapshot(() => ({ scroll: window.scrollY }))
 *   restoreSnapshot((s) => { if (s.scroll) window.scrollTo(0, s.scroll) })
 */
type SwelteSnapshot = Record<string, unknown>
type SwelteSnapshotCapture = () => SwelteSnapshot
type SwelteSnapshotRestore = (snap: SwelteSnapshot) => void
const snapshotCapturers = new Set<SwelteSnapshotCapture>()
const snapshotRestorers = new Set<SwelteSnapshotRestore>()

export function captureSnapshot(fn: SwelteSnapshotCapture): () => void {
	snapshotCapturers.add(fn)
	return () => {
		snapshotCapturers.delete(fn)
	}
}

export function restoreSnapshot(fn: SwelteSnapshotRestore): () => void {
	snapshotRestorers.add(fn)
	return () => {
		snapshotRestorers.delete(fn)
	}
}

export function __swelteCaptureSnapshot(): SwelteSnapshot {
	const out: SwelteSnapshot = {}
	for (const fn of [...snapshotCapturers]) {
		try {
			Object.assign(out, fn())
		} catch {
			/* capturer must never break navigation */
		}
	}
	return out
}

export function __swelteRestoreSnapshot(snap: SwelteSnapshot): void {
	for (const fn of [...snapshotRestorers]) {
		try {
			fn(snap)
		} catch {
			/* restorer must never break traversal */
		}
	}
}

// §1.2 load cache: route-key → tags. `depends()` registers the current
// load's tags during execution; `invalidate(tag)` re-runs loads that
// declared the tag; `invalidateAll()` clears everything.
const loadTags = new Map<string, Set<string>>()
let activeCollect: Set<string> | null = null

export function depends(...tags: string[]): void {
	if (activeCollect) for (const t of tags) activeCollect.add(t)
}

export function invalidate(...tags: string[]): string[] {
	const hit = invalidateTags(tags)
	if (hit.length) {
		const refresh = __routerFn('refreshTagged')
		if (refresh)
			void refresh(hit).catch((error) => console.error('[swelte] tagged refresh failed', error))
	}
	return hit
}

function invalidateTags(tags: string[]): string[] {
	const hit: string[] = []
	for (const [key, set] of loadTags) {
		if (tags.some((t) => set.has(t))) hit.push(key)
	}
	for (const k of hit) loadTags.delete(k)
	return hit
}

/** Awaited tagged invalidation used by the navigation compatibility adapter. */
export async function invalidateAsync(tag: string | URL): Promise<void> {
	const hit = invalidateTags([String(tag)])
	const refresh = __routerFn('refreshTagged')
	if (hit.length && refresh) await refresh(hit)
}

export async function invalidateAll(): Promise<void> {
	loadTags.clear()
	const refresh = __routerFn('refresh')
	if (refresh) await refresh()
}

export function __swelteTrackLoad(
	key: string,
	fn: (register: (...tags: string[]) => void) => unknown
): unknown {
	const prev = activeCollect
	const tags = new Set<string>()
	activeCollect = tags
	try {
		return fn((...values) => {
			for (const value of values) tags.add(value)
		})
	} finally {
		activeCollect = prev
		loadTags.set(key, tags)
	}
}

// Router bridge: generated routes.js reads these lazily via
// `globalThis.__swelteRouterSdk` (routes.js never imports the SDK bundle
// directly — entry-main wires it once at boot).
export const __beforeNav = beforeNav
export const __afterNav = afterNav
export const __captureSnapshot = __swelteCaptureSnapshot
export const __restoreSnapshot = __swelteRestoreSnapshot

if (typeof globalThis !== 'undefined') {
	const g = globalThis as Record<string, unknown>
	if (!g.__swelteRouterSdk) {
		g.__swelteRouterSdk = {
			page,
			navigating,
			updated,
			__beforeNav: beforeNav,
			__afterNav: afterNav,
			__swelteCaptureSnapshot,
			__swelteRestoreSnapshot,
			__swelteTrackLoad,
		}
	}
}

// §2.11 `fail`-lite: form/action failure convention. V side throws `!T`
// with a `{ ok: false, fieldErrors: {...} }` JSON body (status 422 by
// convention; any 4xx works). Client side narrows it without parsing:
//
//   try { await save_name({ name }) }
//   catch (e) { if (isFail(e)) showInline(e.body.fieldErrors) }
//
// No `actions{}` namespace — verbs + `?q` qualifiers already route;
// this is only the typed-failure shape on top.
export interface SwelteFailBody {
	ok: false
	fieldErrors: Record<string, string>
	[key: string]: unknown
}

/** True when `e` is a `SwelteRpcError` carrying a fail-lite body. When
 * `status` is given it must also match (default: any 4xx). */
export function isFail(
	e: unknown,
	status?: number
): e is SwelteRpcError & { body: SwelteFailBody } {
	if (!(e instanceof SwelteRpcError)) return false
	const b = e.body as unknown as Record<string, unknown> | null
	if (b === null || typeof b !== 'object') return false
	if ((b as { ok?: unknown }).ok !== false) return false
	const fe = (b as { fieldErrors?: unknown }).fieldErrors
	if (fe === null || typeof fe !== 'object' || Array.isArray(fe)) return false
	if (status !== undefined) return e.status === status
	return e.status >= 400 && e.status < 500
}

// §2.12 `#app/forms`-lite: `deserialize` only. Pure TS port of SvelteKit's
// `deserialize` — parses the action-result envelope from a `fetch` response
// (`{"type":"success"|"failure"|"error"|"redirect","data"|"error"|"location","status"}`).
// No client router needed: `use:enhance` calls this on the fetch response.
export type SwelteActionResult =
	| { type: 'success'; status: number; data?: unknown }
	| { type: 'failure'; status: number; data?: unknown }
	| { type: 'error'; status: number; error: unknown }
	| { type: 'redirect'; status: number; location: string }

/** Parse a SvelteKit-shaped action response. Throws `SwelteRpcError`-style
 * `Error` on non-JSON or unknown envelope (same surface as `__swelteFetch`). */
export async function deserialize(res: Response): Promise<SwelteActionResult> {
	const text = await res.text()
	let json: Record<string, unknown>
	try {
		json = JSON.parse(text) as Record<string, unknown>
	} catch {
		throw new Error(
			`swelte: deserialize failed — not JSON (HTTP ${res.status}): ${text.slice(0, 120)}`
		)
	}
	const type = json['type']
	if (type === 'success' || type === 'failure') {
		return {
			type,
			status: typeof json['status'] === 'number' ? json['status'] : res.status,
			data: json['data'],
		}
	}
	if (type === 'error') {
		return {
			type,
			status: typeof json['status'] === 'number' ? json['status'] : res.status,
			error: json['error'],
		}
	}
	if (type === 'redirect') {
		const location = json['location']
		if (typeof location !== 'string')
			throw new Error('swelte: deserialize failed — redirect without location')
		return {
			type,
			status: typeof json['status'] === 'number' ? json['status'] : res.status,
			location,
		}
	}
	throw new Error(`swelte: deserialize failed — unknown type ${JSON.stringify(type)}`)
}

// Forms-lite: `use:enhance` / `applyAction` (docs (built) section 1).
// No-JS still works untouched: without JS the browser submits natively and
// `Hand` answers `303` + `Location` (or an HTML-escaped error page). With
// JS, `enhance` intercepts the submit, replays it as `fetch` with
// `Accept: application/json` (so `Hand` keeps the JSON branch), and
// `applyAction` folds the result into the client stores. Verbs return raw
// JSON - never the SvelteKit envelope - so the mapping is
// `deserialize`-first with a raw-JSON fallback (`ok` maps to `success`,
// `!ok` maps to `failure`, a followed redirect maps to `redirect`).

async function swelteSafeJson(res: Response): Promise<unknown> {
	const text = await res.text()
	if (text === '') return null
	try {
		return JSON.parse(text) as unknown
	} catch {
		return text
	}
}

/** Map a raw verb `fetch` response onto a `SwelteActionResult`.
 *  `deserialize` wins when the server speaks the SvelteKit envelope;
 *  otherwise raw bodies map by status (`2xx` to `success`, else to
 *  `failure` with the decoded body as `data`, so `isFail` narrows it
 *  inline). Not user API - `enhance` calls this. */
export async function __swelteActionResult(res: Response): Promise<SwelteActionResult> {
	if (
		typeof res.redirected === 'boolean' &&
		res.redirected &&
		typeof res.url === 'string' &&
		res.url !== ''
	) {
		return { type: 'redirect', status: res.status, location: res.url }
	}
	let probe: SwelteActionResult | null = null
	try {
		const clone = typeof res.clone === 'function' ? res.clone() : res
		probe = await deserialize(clone)
	} catch {
		probe = null
	}
	if (probe) return probe
	if (res.ok) return { type: 'success', status: res.status, data: await swelteSafeJson(res) }
	if (res.status >= 500)
		return { type: 'error', status: res.status, error: await swelteSafeJson(res) }
	return { type: 'failure', status: res.status, data: await swelteSafeJson(res) }
}

export interface SwelteEnhanceSubmit {
	controller: AbortController
	action: URL
	formData: FormData
	formElement: HTMLFormElement
	submitter: HTMLElement | null
	cancelled: boolean
	cancel: () => void
}

export interface SwelteEnhanceUpdateOptions {
	reset?: boolean
	invalidate?: boolean
}

export type SwelteEnhanceResultHandler = (
	result: SwelteActionResult,
	update: (opts?: SwelteEnhanceUpdateOptions) => Promise<void>
) => void | Promise<void>

export type SwelteEnhanceCallback = (
	input: SwelteEnhanceSubmit
) => void | SwelteEnhanceResultHandler | Promise<void | SwelteEnhanceResultHandler>

async function swelteGotoOrReload(location: string): Promise<void> {
	const fn = __routerFn('goto')
	if (fn) {
		await fn(location)
		return
	}
	if (typeof globalThis.location !== 'undefined') globalThis.location.href = location
}

function swelteActionRevision(): unknown {
	return (globalThis as unknown as { __swelteRoutes?: { actionRevision?: unknown } }).__swelteRoutes
		?.actionRevision
}

/** Default result handling for `enhance` - also usable standalone:
 *  `success` invalidates cached loads (default) and publishes the payload
 *  on `page.form`, `failure`/`error` publish on `page.form` too (action
 *  failures stay inline per the `loadPage` contract - never `page.error`),
 *  `redirect` navigates via the client router (`goto`, `location.href`
 *  fallback outside the browser router). */
export async function applyAction(
	result: SwelteActionResult,
	opts: { invalidate?: boolean; signal?: AbortSignal } = {}
): Promise<void> {
	const revision = swelteActionRevision()
	const current = () => !opts.signal?.aborted && revision === swelteActionRevision()
	if (!current()) return
	const doInvalidate = opts.invalidate ?? true
	if (result.type === 'redirect') {
		navigating.set(null)
		await swelteGotoOrReload(result.location)
		return
	}
	if (result.type === 'success') {
		if (doInvalidate) await invalidateAll()
		if (!current()) return
		page.set({ ...page.get(), status: result.status, error: undefined, form: result.data ?? null })
		const setForm = __routerFn('setForm')
		if (setForm) await setForm(result.data ?? null, result.status)
		navigating.set(null)
		return
	}
	if (result.type === 'error') {
		const body = result.error
		const message =
			body && typeof body === 'object' && 'message' in body
				? String(body.message)
				: typeof body === 'string'
					? body
					: 'action failed'
		const error = { status: result.status, message }
		page.set({ ...page.get(), status: result.status, error, form: null })
		const setError = __routerFn('setError')
		if (setError) await setError(error)
		navigating.set(null)
		return
	}
	page.set({ ...page.get(), status: result.status, error: undefined, form: result.data ?? null })
	const setForm = __routerFn('setForm')
	if (setForm) await setForm(result.data ?? null, result.status)
	navigating.set(null)
}

/** Svelte action: `use:enhance` (no-arg) or `use:enhance(cb)` with the
 *  SvelteKit callback shape (`({ action, formData, cancel }) =>
 *  async ({ result, update }) => ...`). The default `update()` is
 *  `applyAction` + form reset. Structural typing only - no `svelte/*`
 *  import, so `sdk.ts` stays dependency-free. */
export function enhance(
	node: HTMLFormElement,
	cb?: SwelteEnhanceCallback
): { update?: (next?: SwelteEnhanceCallback) => void; destroy: () => void } {
	let current = cb
	let controller: AbortController | null = null
	const onSubmit = (e: Event) => {
		// This must happen in the event listener's synchronous call stack.
		e.preventDefault()
		controller?.abort()
		controller = new AbortController()
		const requestController = controller
		const revision = swelteActionRevision()
		const currentRequest = () =>
			!requestController.signal.aborted && revision === swelteActionRevision()
		void (async () => {
			const submit = e as SubmitEvent & { submitter?: HTMLElement | null }
			const formData = new FormData(node, submit.submitter ?? undefined)
			const rawAction =
				submit.submitter?.getAttribute('formaction') ?? node.getAttribute('action') ?? ''
			const base =
				typeof globalThis.location !== 'undefined' ? globalThis.location.href : 'http://localhost/'
			const action = new URL(rawAction === '' ? base : rawAction, base)
			const method = (
				submit.submitter?.getAttribute('formmethod') ??
				node.getAttribute('method') ??
				'post'
			).toUpperCase()
			const input: SwelteEnhanceSubmit = {
				controller: requestController,
				action,
				formData,
				formElement: node,
				submitter: submit.submitter ?? null,
				cancelled: false,
				cancel: () => {
					input.cancelled = true
				},
			}
			let onResult: SwelteEnhanceResultHandler | null = null
			try {
				if (current) onResult = (await current(input)) ?? null
			} catch {
				return
			}
			if (input.cancelled || !currentRequest()) return
			const from = typeof globalThis.location !== 'undefined' ? globalThis.location.pathname : null
			navigating.set({ from, to: action.pathname })
			let res: Response
			try {
				if (method === 'GET') {
					for (const [key, value] of formData.entries())
						action.searchParams.append(key, typeof value === 'string' ? value : value.name)
				}
				const enctype =
					submit.submitter?.getAttribute('formenctype') ??
					node.getAttribute('enctype') ??
					'application/x-www-form-urlencoded'
				let body: BodyInit = formData
				if (
					enctype === 'application/x-www-form-urlencoded' &&
					typeof formData.entries === 'function'
				) {
					const encoded = new URLSearchParams()
					for (const [key, value] of formData.entries())
						encoded.append(key, typeof value === 'string' ? value : value.name)
					body = encoded
				}
				res = await fetch(action.toString(), {
					method,
					...(method === 'GET' ? {} : { body }),
					headers: { accept: 'application/json' },
					signal: requestController.signal,
				})
			} catch {
				if (controller === requestController && currentRequest()) navigating.set(null)
				return
			}
			const result = await __swelteActionResult(res)
			if (!currentRequest()) return
			const update = async (updateOpts: SwelteEnhanceUpdateOptions = {}): Promise<void> => {
				if (!currentRequest()) return
				if (result.type === 'success' && (updateOpts.reset ?? true)) {
					try {
						node.reset()
					} catch {
						/* non-DOM stub */
					}
				}
				const currentPath =
					typeof globalThis.location !== 'undefined'
						? globalThis.location.pathname
						: action.pathname
				if (action.pathname !== currentPath && result.type !== 'redirect') {
					if (result.type === 'success' && (updateOpts.invalidate ?? true)) await invalidateAll()
					return
				}
				await applyAction(result, {
					invalidate: updateOpts.invalidate,
					signal: requestController.signal,
				})
			}
			if (onResult) {
				await onResult(result, update)
				return
			}
			await update()
		})()
			.catch((error: unknown) => {
				if (!requestController.signal.aborted)
					console.error('[swelte] form submission failed', error)
			})
			.finally(() => {
				if (controller === requestController && currentRequest()) navigating.set(null)
			})
	}
	node.addEventListener('submit', onSubmit)
	return {
		update: (next?: SwelteEnhanceCallback) => {
			current = next
		},
		destroy: () => {
			controller?.abort()
			node.removeEventListener('submit', onSubmit)
		},
	}
}

export function enhanceKit(
	node: HTMLFormElement,
	callback?: (
		input: SwelteEnhanceSubmit
	) =>
		| void
		| ((input: {
				result: SwelteActionResult
				update: (options?: { reset?: boolean; invalidateAll?: boolean }) => Promise<void>
		  }) => void | Promise<void>)
		| Promise<
				| void
				| ((input: {
						result: SwelteActionResult
						update: (options?: { reset?: boolean; invalidateAll?: boolean }) => Promise<void>
				  }) => void | Promise<void>)
		  >
) {
	const adapt = (next: typeof callback): SwelteEnhanceCallback | undefined =>
		next
			? async (input) => {
					const handler = await next(input)
					if (!handler) return
					return (result, update) =>
						handler({
							result,
							update: (opts = {}) => update({ reset: opts.reset, invalidate: opts.invalidateAll }),
						})
				}
			: undefined
	const control = enhance(node, adapt(callback))
	return {
		destroy: control.destroy,
		update: (next?: typeof callback) => control.update?.(adapt(next)),
	}
}

// P0 item 3: typed errors with status preservation (SvelteKit `error()`
// lite). The V side throws `swelte_error(status, message)` (a
// `SwelteError` struct value); the harness threads it to `+error` props
// with the status. On the wire it stays `{ error, fn, path, ... }` —
// this helper builds one from a status + message pair, and `isRedirect`
// narrows 3xx envelopes (load envelope `status: 3xx` + Location).
export function swelteError(status: number, message: string): SwelteRpcError {
	const body: SwelteErrorShape = { error: message, status, location: '' }
	return new SwelteRpcError('', 'swelte_error', status, body, message)
}

/** True when the error/response carries a redirect (3xx + Location). */
export function isRedirect(e: unknown): e is SwelteRpcError {
	if (e instanceof SwelteRpcError) {
		if (e.status >= 300 && e.status < 400) return true
		const loc =
			(e.body as { location?: unknown } | null)?.location ??
			(e.body as { headers?: Record<string, unknown> } | null)?.headers?.['location']
		return typeof loc === 'string' && loc !== ''
	}
	if (e !== null && typeof e === 'object') {
		const s = (e as { status?: unknown }).status
		return typeof s === 'number' && s >= 300 && s < 400
	}
	return false
}

/** True when a `#lib` rel path is backend-only: a `backend` path segment
 * at any depth, or a V-native `_backend.v` suffix. Kept name
 * `isLibServerPath` (public API) — semantics are backend-only.
 * (Body duplicated from `gen/paths.ts`: sdk.ts must stay browser-safe,
 * no node imports; keep both in sync.) */
export function isBackendMod(mod: string): boolean {
	const norm = mod.split('\\').join('/').replace(/\.v$/, '')
	const parts = norm.split('/').filter(Boolean)
	if (parts.includes('backend')) return true
	const stem = parts.pop() ?? ''
	return stem.endsWith('_backend')
}

export function isLibServerPath(libRel: string): boolean {
	return isBackendMod(libRel)
}
