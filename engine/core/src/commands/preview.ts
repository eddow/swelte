// `swelte preview`: run the built V binary only (vite-less prod run).
// Serves dist/ + API on one port. No Vite involved.
import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
// join resolves the binary/dist paths below (core never probes for SSR bridges).
import { join, resolve } from 'node:path'
import { onSpawnError, requireFreePort, takePort, waitPort } from './dev.js'
import type { Ctx } from './types.js'

export async function runPreview(ctx: Ctx): Promise<void> {
	const root = resolve(String(ctx.opts.root ?? process.cwd()))
	try {
		const { loadDotenv } = await import('../toolchain.js')
		loadDotenv(root)
	} catch {
		/* dotenv is best-effort */
	}
	const port = takePort(ctx.opts.port, 4173)
	const binary = String(ctx.opts.binary ?? join(root, 'dist', 'server'))
	if (!existsSync(binary)) {
		throw new Error(`no binary at ${binary} — run ‘swelte build’ first`)
	}
	if (!existsSync(join(root, 'dist', 'index.html'))) {
		throw new Error(`no dist/index.html in ${root} — run ‘swelte build’ first`)
	}
	// Item pass-through: config knobs → preview env (env wins when set).
	try {
		const { loadConfig } = await import('../gen/config.js')
		const cfg = await loadConfig(root)
		if (!process.env.SWELTE_TRAILING_SLASH && cfg.trailingSlash !== 'ignore')
			process.env.SWELTE_TRAILING_SLASH = cfg.trailingSlash
		if (!process.env.SWELTE_CSRF_CHECK_ORIGIN && cfg.csrf === 'enforce')
			process.env.SWELTE_CSRF_CHECK_ORIGIN = '1'
		if (!process.env.SWELTE_METHOD_OVERRIDE && cfg.methodOverride)
			process.env.SWELTE_METHOD_OVERRIDE = '1'
		if (!process.env.SWELTE_VERSION && cfg.version !== '') process.env.SWELTE_VERSION = cfg.version
	} catch {
		/* config unreadable — env only */
	}
	await requireFreePort(port)
	ctx.log(`starting ${binary} on :${port} (dist/ + API, no Vite)`)
	// Core SSR-blind (SPA-only): static/SPA/JSON. The SSR adapter
	// (`@swelte/ssr-qjs`) owns the renderer env (`SWELTE_SSR*`) via its own
	// wrapper — core starts nothing and injects nothing.
	const extra: Record<string, string> = {}
	let child: ChildProcess | null = spawn(binary, [], {
		cwd: root,
		env: {
			...process.env,
			PORT: String(port),
			SWELTE_DIST: 'dist',
			...extra,
		},
		stdio: ['ignore', 'pipe', 'pipe'],
	})
	onSpawnError(child, 'preview binary', ctx.log)
	child.stdout?.on('data', (d: Buffer) => process.stdout.write(`[preview:${port}] ${d}`))
	child.stderr?.on('data', (d: Buffer) => process.stderr.write(`[preview:${port}] ${d}`))
	child.on('exit', (code) => {
		child = null
		ctx.log(`preview binary exited (code ${code})`)
	})
	if (!(await waitPort(port, 15000))) {
		try {
			child?.kill('SIGTERM')
		} catch {
			/* ignore */
		}
		throw new Error(`preview binary did not listen on :${port} within 15s`)
	}
	ctx.log(`ready: http://localhost:${port}`)
	let stopping = false
	await new Promise<void>((resolveDone) => {
		const stop = () => {
			if (stopping) return
			stopping = true
			ctx.log('shutting down...')
			try {
				child?.kill('SIGTERM')
			} catch {
				/* ignore */
			}
			setTimeout(() => {
				try {
					child?.kill('SIGKILL')
				} catch {
					/* ignore */
				}
				resolveDone()
			}, 1200)
		}
		process.once('SIGINT', stop)
		process.once('SIGTERM', stop)
		if (process.stdin.isTTY) {
			ctx.log('shortcuts: [q]uit')
			const onKey = (chunk: Buffer) => {
				if ((chunk.toString()[0] ?? '').toLowerCase() === 'q') {
					try {
						process.stdin.off('data', onKey)
					} catch {
						/* ignore */
					}
					stop()
				}
			}
			process.stdin.on('data', onKey)
			process.once('exit', () => {
				try {
					process.stdin.off('data', onKey)
				} catch {
					/* ignore */
				}
			})
		}
	})
	try {
		process.stdin.pause()
	} catch {
		/* ignore */
	}
	try {
		process.stdin.removeAllListeners('data')
	} catch {
		/* ignore */
	}
}
