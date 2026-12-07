import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { toolchainEnv, vvmV } from '../toolchain.js'
import { adaptVCForEmscripten } from './wasm-c-compat.js'

export type EmscriptenWasmOptions = {
	vBin: string
	entryV: string
	outWasm: string
	exports: string[]
	moduleRoot?: string
	extraCSources?: string[]
}

function commandError(label: string, error: unknown): Error {
	const detail = error as { stderr?: Buffer; stdout?: Buffer; message?: string }
	return new Error(
		`${label}: ${detail.stderr?.toString().trim() || detail.stdout?.toString().trim() || detail.message || String(error)}`
	)
}

/** Compile frontend V through C and Boehm to an Emscripten ES module + WASM. */
export function compileEmscriptenWasm(opts: EmscriptenWasmOptions): {
	jsPath: string
	cPath: string
} {
	const outWasm = resolve(opts.outWasm)
	if (!outWasm.endsWith('.wasm')) throw new Error(`expected .wasm output: ${outWasm}`)
	const jsPath = `${outWasm.slice(0, -5)}.js`
	const cPath = `${outWasm.slice(0, -5)}.c`
	const vRoot = resolve(process.env.SWELTE_V_ROOT || dirname(vvmV(import.meta.url) || opts.vBin))
	const gc = join(vRoot, 'thirdparty/libgc/gc.c')
	const gcInclude = join(vRoot, 'thirdparty/libgc/include')
	if (!existsSync(gc)) throw new Error(`V Boehm GC source missing: ${gc}`)
	const coreRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
	const compat = join(coreRoot, 'templates/emscripten-compat.h')
	const pathArgs = opts.moduleRoot ? ['-path', `${opts.moduleRoot}|@vlib|@vmodules`] : []
	mkdirSync(dirname(outWasm), { recursive: true })
	try {
		execFileSync(
			opts.vBin,
			[
				...pathArgs,
				'-os',
				'wasm32_emscripten',
				'-enable-globals',
				'-gc',
				'boehm',
				'-d',
				'no_backtrace',
				'-o',
				cPath,
				opts.entryV,
			],
			{
				stdio: ['ignore', 'pipe', 'pipe'],
				env: toolchainEnv(),
			}
		)
	} catch (error) {
		throw commandError(`V C frontend compile failed for ${opts.entryV}`, error)
	}
	writeFileSync(cPath, adaptVCForEmscripten(readFileSync(cPath, 'utf8')))
	const exported = [
		...new Set([
			...opts.exports.map((name) => `_${name}`),
			'_swelte_alloc',
			'__vinit',
			'_malloc',
			'_free',
		]),
	]
	const args = [
		`-I${gcInclude}`,
		'-include',
		compat,
		'-O0',
		'-sALLOW_MEMORY_GROWTH=1',
		'-sMAXIMUM_MEMORY=4294967296',
		'-sMODULARIZE=1',
		'-sEXPORT_ES6=1',
		'-sENVIRONMENT=web',
		'--no-entry',
		`-sEXPORTED_FUNCTIONS=${exported.join(',')}`,
		'-o',
		jsPath,
		cPath,
		...(opts.extraCSources ?? []),
		gc,
	]
	const emcc = process.env.SWELTE_EMCC || 'emcc'
	const hostEmcc = spawnSync(emcc, ['--version'], { stdio: 'ignore' }).status === 0
	try {
		if (hostEmcc) {
			execFileSync(emcc, args, { stdio: ['ignore', 'pipe', 'pipe'] })
		} else {
			const mounts = new Set<string>()
			for (const path of [dirname(outWasm), vRoot, coreRoot, ...(opts.extraCSources ?? [])]) {
				const dir = path.endsWith('.c') ? dirname(path) : path
				mounts.add(resolve(dir))
			}
			const dockerArgs = ['run', '--rm']
			for (const path of mounts) dockerArgs.push('-v', `${path}:${path}`)
			dockerArgs.push(
				'-w',
				dirname(outWasm),
				process.env.SWELTE_EMSDK_IMAGE || 'emscripten/emsdk:3.1.69',
				'emcc',
				...args
			)
			execFileSync('docker', dockerArgs, { stdio: ['ignore', 'pipe', 'pipe'] })
		}
	} catch (error) {
		throw commandError(`Emscripten frontend compile failed for ${opts.entryV}`, error)
	}
	return { jsPath, cPath }
}
