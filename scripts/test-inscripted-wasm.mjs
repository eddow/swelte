#!/usr/bin/env node
// Optional cross-project regression for the original inscripted failure.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { compileLibWasm } from '../engine/core/dist/vite/wasm.js'

const execFileAsync = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const gameRoot = resolve(process.env.SWELTE_INSCRIPTED_ROOT || join(root, '../inscripted'))
const source = join(gameRoot, 'src/lib/sim.v')
if (!existsSync(source)) throw new Error(`inscripted source missing: ${source}`)
const work = mkdtempSync(join(tmpdir(), 'swelte-inscripted-wasm-'))
const page = `<!doctype html><div id="result">PENDING</div><script type="module">
import { __swelteWasmCall } from '/sdk.js'
try {
 const call=(fn,value)=>__swelteWasmCall('/sim.wasm',fn,{state:value},[{name:'state',kind:'string',vtype:'string'}],'string','/sim.js')
 let tick=await call('sim_tick','')
 const list=await call('sim_list','')
 if (!tick || !list) throw Error('empty sim result')
 for(let i=0;i<20;i++) tick=await call('sim_tick',tick.split('~')[0])
 document.querySelector('#result').textContent='PASS:'+tick.length+':'+list.length
} catch(e){document.querySelector('#result').textContent='FAIL:'+e.stack}
</script>`

try {
	compileLibWasm(readFileSync(source, 'utf8'), 'sim', join(work, 'sim.wasm'), 'src/lib/sim.v', work)
	const files = {
		'/sim.js': ['text/javascript', join(work, 'sim.js')],
		'/sim.wasm': ['application/wasm', join(work, 'sim.wasm')],
		'/sdk.js': ['text/javascript', join(root, 'engine/core/dist/sdk.js')],
	}
	const server = createServer((req, res) => {
		if (req.url === '/') { res.setHeader('content-type', 'text/html'); res.end(page); return }
		const entry = files[req.url]
		if (!entry) { res.writeHead(404).end(); return }
		res.setHeader('content-type', entry[0]); res.end(readFileSync(entry[1]))
	})
	await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
	try {
		const { stdout } = await execFileAsync(process.env.SWELTE_CHROME || 'google-chrome', [
			'--headless=new', '--disable-gpu', '--no-sandbox', '--virtual-time-budget=30000',
			'--dump-dom', `http://127.0.0.1:${server.address().port}/`,
		], { timeout: 45000, maxBuffer: 8 * 1024 * 1024 })
		const result = stdout.match(/<div id="result">([^<]+)<\/div>/)?.[1]
		assert.ok(result?.startsWith('PASS:'), `inscripted browser check: ${result || 'no result'}`)
		console.log(result)
	} finally {
		await new Promise((ok) => server.close(ok))
	}
} finally {
	rmSync(work, { recursive: true, force: true })
}
