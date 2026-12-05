#!/usr/bin/env node
// Browser memory regression for V's C backend + Emscripten. Requires Docker and Chrome.
import assert from 'node:assert/strict'
import { execFileSync, execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { compileEmscriptenWasm } from '../engine/core/dist/vite/wasm-emscripten.js'

const runAsync = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fixture = join(root, 'scripts/fixtures/wasm-memory.v')
const metrics = join(root, 'scripts/fixtures/wasm-memory-metrics.c')
const vRoot = resolve(process.env.SWELTE_V_ROOT || join(root, 'engine/vvm/versions/v0.5.2'))
const v = join(vRoot, 'v')
const image = process.env.SWELTE_EMSDK_IMAGE || 'emscripten/emsdk:3.1.69'
const chrome = process.env.SWELTE_CHROME || 'google-chrome'
const work = mkdtempSync(join(tmpdir(), 'swelte-wasm-memory-'))

function run(bin, args, opts = {}) {
	return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
}

function browserPage() {
	return `<!doctype html><meta charset="utf-8"><div id="result">PENDING</div>
<script type="module">
import createModule from '/probe.js'
import { __swelteWasmCall } from '/sdk.js'
  try {
    const Module = await createModule()
    Module.__vinit(0, 0)
    const check = (v, want, label) => { if (v !== want) throw new Error(label + ': ' + v + ' != ' + want) }
    const rp = Module._malloc(12)
    const read = (fn) => {
      fn(rp)
      const p = Module.HEAP32[rp >> 2], n = Module.HEAP32[(rp + 4) >> 2]
      if (p < 0 || n < 0 || p + n > Module.HEAPU8.length) throw new Error('invalid string return')
      return new TextDecoder().decode(Module.HEAPU8.subarray(p, p + n))
    }
    check(Module._first_char(), 120, 'first byte')
    check(read(Module._long_chain), 'abcdefghijklmnopqrstuvwxyz', 'long expression')
    check(Module._add(17, 25), 42, 'integer ABI')
    const text = new TextEncoder().encode('hello wasm')
    // V owns input bytes via GC, so a function may retain them safely.
    // JS owns only the temporary descriptor and return slot.
    const inputData = Module._swelte_alloc(text.length)
    const inputStruct = Module._malloc(12)
    Module.HEAPU8.set(text, inputData)
    Module.HEAP32[inputStruct >> 2] = inputData
    Module.HEAP32[(inputStruct + 4) >> 2] = text.length
    Module.HEAP32[(inputStruct + 8) >> 2] = 0
    check(read((out) => Module._echo(out, inputStruct)), 'hello wasm', 'string ABI')
    Module._free(inputStruct)
    check(await __swelteWasmCall('/probe.wasm', 'echo', { value: 'sdk round trip' }, [{ name: 'value', kind: 'string', vtype: 'string' }], 'string', '/probe.js'), 'sdk round trip', 'SDK string ABI')
    check(await __swelteWasmCall('/probe.wasm', 'add', { a: 17, b: 25 }, [{ name: 'a', kind: 'int', vtype: 'int' }, { name: 'b', kind: 'int', vtype: 'int' }], 'int', '/probe.js'), 42, 'SDK numeric ABI')
    for (let i = 0; i < 500; i++) check(await __swelteWasmCall('/probe.wasm', 'echo', { value: 'sdk round trip' }, [{ name: 'value', kind: 'string', vtype: 'string' }], 'string', '/probe.js'), 'sdk round trip', 'repeated SDK call')
    for (let i = 0; i < 2000; i++) {
      const data = Module._swelte_alloc(text.length)
      const descriptor = Module._malloc(12)
      Module.HEAPU8.set(text, data)
      Module.HEAP32[descriptor >> 2] = data
      Module.HEAP32[(descriptor + 4) >> 2] = text.length
      Module.HEAP32[(descriptor + 8) >> 2] = 0
      check(read((out) => Module._echo(out, descriptor)), 'hello wasm', 'repeated string ABI')
      Module._free(descriptor)
    }
    const pagesBeforeLarge = Module.HEAPU8.length / 65536
    check(Module._large_alloc(20 * 1024 * 1024), 240, '20 MiB allocation')
    const pagesAfterLarge = Module.HEAPU8.length / 65536
    if (pagesAfterLarge <= pagesBeforeLarge) throw new Error('demand-driven memory growth did not occur')
    check(Module._save_state(), 600, 'save state')
    check(read(Module._read_state), 'x'.repeat(600), 'retained state')
    const heap0 = Module._swelte_gc_heap_size()
    for (let i = 0; i < 2000; i++) check(Module._first_char(), 120, 'batch 1 byte #' + i)
    Module._swelte_gc_collect()
    const heap1 = Module._swelte_gc_heap_size()
    check(read(Module._read_state), 'x'.repeat(600), 'retained after collection')
    for (let i = 0; i < 2000; i++) check(Module._first_char(), 120, 'batch 2 byte #' + i)
    Module._swelte_gc_collect()
    const heap2 = Module._swelte_gc_heap_size()
    const free = Module._swelte_gc_free_bytes()
    if (heap2 > heap1 + 65536) throw new Error('heap did not stabilize: ' + heap1 + ' -> ' + heap2)
    if (free <= 0) throw new Error('GC has no reusable free space')
    Module._clear_state()
    check(read(Module._read_state), '', 'cleared state')
    Module._free(rp)
    document.getElementById('result').textContent = 'PASS:' + [heap0,heap1,heap2,free,Module.HEAPU8.length / 65536].join(':')
  } catch (e) { document.getElementById('result').textContent = 'FAIL:' + String(e) }
</script>`
}

async function browserCheck() {
	const server = createServer((req, res) => {
		const files = { '/': ['text/html', join(work, 'index.html')], '/probe.js': ['text/javascript', join(work, 'probe.js')], '/probe.wasm': ['application/wasm', join(work, 'probe.wasm')], '/sdk.js': ['text/javascript', join(root, 'engine/core/dist/sdk.js')] }
		const entry = files[req.url]
		if (!entry) { res.writeHead(404).end(); return }
		res.setHeader('content-type', entry[0])
		res.end(readFileSync(entry[1]))
	})
	await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
	try {
		const port = server.address().port
		const { stdout } = await runAsync(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--virtual-time-budget=15000', '--dump-dom', `http://127.0.0.1:${port}/`], { timeout: 30000, maxBuffer: 8 * 1024 * 1024 })
		const result = stdout.match(/<div id="result">([^<]+)<\/div>/)?.[1]
		assert.ok(result?.startsWith('PASS:'), `browser memory check: ${result || 'no result'}`)
		return result
	} finally {
		await new Promise((ok) => server.close(ok))
	}
}

try {
	console.log(`V: ${run(v, ['version']).trim()}`)
	console.log(`Emscripten image: ${image}`)
	// First establish the source-language expectation, independently of Wasm.
	const native = join(work, 'native.v')
	writeFileSync(native, readFileSync(fixture, 'utf8') + '\nfn main() { println(first_char()) }\n')
	assert.equal(run(v, ['-enable-globals', '-gc', 'boehm', 'run', native]).trim(), '120')
	compileEmscriptenWasm({
		vBin: v,
		entryV: fixture,
		outWasm: join(work, 'probe.wasm'),
		exports: ['swelte_alloc', 'first_char', 'long_chain', 'large_alloc', 'echo', 'add', 'save_state', 'read_state', 'clear_state', 'swelte_gc_heap_size', 'swelte_gc_free_bytes', 'swelte_gc_collect'],
		extraCSources: [metrics],
	})
	writeFileSync(join(work, 'index.html'), browserPage())
	console.log(await browserCheck())
} finally {
	if (process.env.SWELTE_KEEP_WASM_WORK) console.error(`kept ${work}`)
	else rmSync(work, { recursive: true, force: true })
}
