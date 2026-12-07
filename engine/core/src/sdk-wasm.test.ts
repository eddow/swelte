import assert from 'node:assert/strict'
import { test } from 'node:test'
import { __registerLibFallback, __swelteWasmCall, SwelteRpcError } from './sdk.js'

test('an existing Emscripten export trap never invokes a fallback', async () => {
	let fallbackCalls = 0
	__registerLibFallback('trap_probe', () => {
		fallbackCalls++
		return 7
	})
	const moduleUrl = `data:text/javascript,${encodeURIComponent(`export default async () => ({
  HEAPU8: new Uint8Array(65536), __vinit() {}, _malloc() { return 64 }, _free() {},
  _swelte_alloc() { return 128 }, _trap_probe() { throw new WebAssembly.RuntimeError('unreachable') }
})`)}`
	await assert.rejects(
		__swelteWasmCall('test:trap', 'trap_probe', {}, [], 'int', moduleUrl),
		(error: unknown) =>
			error instanceof SwelteRpcError && error.body?.kind === 'trap' && error.body?.pages === 1
	)
	assert.equal(fallbackCalls, 0)
})

test('a failed Emscripten load can retry the same URL', async () => {
	const key = '__swelteRetryProbe'
	;(globalThis as Record<string, unknown>)[key] = 0
	const moduleUrl = `data:text/javascript,${encodeURIComponent(`export default async () => {
  globalThis.${key}++;
  if (globalThis.${key} === 1) throw new Error('transient fetch failure');
  return { HEAPU8: new Uint8Array(65536), __vinit() {}, _malloc() { return 64 },
    _free() {}, _swelte_alloc() { return 128 }, _retry_probe() { return 42 } };
}`)}`
	try {
		await assert.rejects(
			__swelteWasmCall('test:retry', 'retry_probe', {}, [], 'int', moduleUrl),
			SwelteRpcError
		)
		assert.equal(await __swelteWasmCall('test:retry', 'retry_probe', {}, [], 'int', moduleUrl), 42)
		assert.equal((globalThis as Record<string, unknown>)[key], 2)
	} finally {
		delete (globalThis as Record<string, unknown>)[key]
	}
})
