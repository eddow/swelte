<script lang="ts">
import DocsNav from '#lib/DocsNav.svelte'
</script>

<div class="breadcrumbs text-sm">
	<ul>
		<li><a href="/">Home</a></li>
		<li>From SvelteKit</li>
	</ul>
</div>

<h1 class="text-4xl font-bold mt-2">Coming from SvelteKit</h1>
<p class="py-4 opacity-80">
	Svelte 5 stays on the frontend; V replaces the Node backend. File names look familiar on purpose —
	runtimes, data flow, and a few conventions differ.
</p>

<div class="overflow-x-auto">
	<table class="table table-zebra table-sm">
		<thead>
			<tr>
				<th>SvelteKit</th>
				<th>Swelte</th>
				<th>Notes</th>
			</tr>
		</thead>
		<tbody>
			<tr>
				<td><code>+page.svelte</code></td>
				<td><code>+page.svelte</code> or <code>about.svelte</code></td>
				<td>
					Same component, two spellings: <code>about.svelte</code> ⇔
					<code>about/+page.svelte</code>
					(both → <code>/about</code>). One triple per URL — mixing
					<code>foo.*</code>
					+ <code>foo/+page.*</code> is a build error.
				</td>
			</tr>
			<tr>
				<td><code>+page.ts / +page.server.ts</code></td>
				<td>
					<code>+page.v</code>
					+ <code>+page.ts</code> (or flat <code>about.v</code> + <code>about.ts</code>)
				</td>
				<td>
					Server <code>@&#91;load]</code> = page load cascade; universal sibling = sync view-model
					transform (async only when <code>ssr=false</code>). <code>.svelte</code>/<code>.v</code>
					pair by mod path — no cross-pairing.
				</td>
			</tr>
			<tr>
				<td><code>+layout.svelte</code></td>
				<td><code>+route.svelte</code></td>
				<td>
					Wrapper per subtree, <code>children</code> snippet +
					<code>&#123;@render&#125;</code>
					outlet. SSR composes the chain server-side; client hydrates it in place.
				</td>
			</tr>
			<tr>
				<td><code>+layout.server.ts</code></td>
				<td><code>+route.v (@&#91;load])</code></td>
				<td>
					Same cascade slot. <code>(req)</code> at level 0, <code>(req, parent T)</code> deeper —
					typed value instead of parent() directly.
				</td>
			</tr>
			<tr>
				<td><code>+server.ts</code></td>
				<td><code>SwelteResponse</code> in the leaf <code>.v</code></td>
				<td>
					No standalone file. Verbs on the route file; full header/cookie/status/binary control.
				</td>
			</tr>
			<tr>
				<td><code>+error.svelte</code> (per-dir)</td>
				<td>inherited directory <code>+error.svelte</code></td>
				<td>
					Nearest physical ancestor, including route groups; retains wrappers strictly above its
					directory. Props <code>&#123; status?, message? &#125;</code>, matching SSR/client
					selection and parent fallback.
				</td>
			</tr>
			<tr>
				<td><code>params/*.ts</code></td>
				<td><code>src/matchers.v @&#91;matcher]</code></td>
				<td>Central file + codegen'd JS mirrors. <code>[id=integer]</code> builtin.</td>
			</tr>
			<tr>
				<td><code>hooks.server.ts</code></td>
				<td><code>+route.v</code> + <code>src/app.v</code></td>
				<td>
					Subtree middleware stays local;
					<code>@&#91;startup]/@&#91;reroute]</code>
					handle boot + rewrite (scheduled ticks are the <code>@[cron]</code> Plus plugin — explicit
					registration).
				</td>
			</tr>
			<tr>
				<td><code>src/lib/server/*</code></td>
				<td><code>src/lib/**/backend/</code></td>
				<td>Physical: backend-only files are a build error from browser/WASM imports.</td>
			</tr>
		</tbody>
	</table>
</div>

<h2 class="text-2xl font-bold mt-8">Data loading</h2>
<ul class="list-disc list-inside opacity-80 space-y-1 mt-2 text-sm">
	<li>
		<code>@&#91;load]</code>
		runs server-side for HTML, navigation and refresh. Interaction data also comes from stubs (<code
			>@&#91;get]</code
		>/<code>@&#91;rpc]</code>). Components must not call stubs at top level during SSR (build error)
		— move load-time data into
		<code>$props()</code>, keep stubs for handlers.
	</li>
	<li>
		Universal sibling <code>&lt;basename&gt;.ts</code> (<code>admin.ts</code>
		for
		<code>admin.svelte</code>) exports <code>load(&#123; params, props, url &#125;)</code> — a sync
		view-model transform inside render (async only when <code>ssr = false</code>). No
		<code>parent()</code>
		— the parent value arrives as a typed fn param.
	</li>
	<li>
		Cache tags: <code>depends(...tags)</code> registers tags;
		<code>invalidate(...tags)</code>
		/ <code>invalidateAll()</code> refresh affected active loads and resolve after page state is
		committed.
	</li>
	<li>
		Load envelope: <code>SwelteLoadResult&#123; status, headers, cookies, body &#125;</code> opts
		into status/headers/cookies on the HTML navigation. Non-200 renders
		<code>+error</code>. Throw with status via <code>swelte_error(status, msg)</code> (V) /
		<code>swelteError(status, msg)</code>
		(TS); <code>isRedirect(e)</code> narrows 3xx.
	</li>
	<li>
		No <code>fail(422, …)</code> helper — throw <code>!T</code> with a
		<code>&#123; ok: false, fieldErrors &#125;</code>
		body, narrow with <code>isFail(e)</code>.
	</li>
</ul>

<h2 class="text-2xl font-bold mt-8">Client router</h2>
<ul class="list-disc list-inside opacity-80 space-y-1 mt-2 text-sm">
	<li>
		History-driven: link-click interception (incl.
		<code>data-sveltekit-reload</code>/<code>data-swelte-reload</code>
		full-reload,
		<code>...-noscroll</code>/<code>...-noreplace</code>/<code>...-preload-data</code>/<code
			>...-preload-code</code
		>
		<code>off</code>
		honored) + hover prefetch + <code>popstate</code>.
	</li>
	<li>
		<code>goto(url, &#123; replaceState?, noPreload?, noPreloadCode? &#125;)</code>,
		<code>preloadData(url)</code>
		(JSON probe, no DOM write),
		<code>preloadCode(url)</code>
		(chunk warm, no DOM write),
		<code>pushState(url, &#123; 'page-state' &#125;)</code>
		/
		<code>replaceState(url, &#123; 'page-state' &#125;)</code>
		(shallow — no reload, no load re-run;
		<code>page.state</code>
		survives traversal, never sent to the server).
	</li>
	<li>
		<code>captureSnapshot(fn)</code>
		/ <code>restoreSnapshot(fn)</code> (manual
		<code>export const snapshot</code>
		lite — captured on <code>goto</code>, replayed on
		<code>popstate</code>); <code>beforeNavigate</code> (cancellable via <code>cancel()</code>) /
		<code>afterNavigate</code>
		/ <code>onNavigate</code>;
		<code>page</code>/<code>navigating</code>/<code>updated</code>
		stores (<code>checkUpdated()</code>
		flips <code>updated</code> by polling the
		<code>X-Swelte-Version</code>
		header).
	</li>
	<li>
		Layout composition (<code>export const layout = false | true | 'dir'</code>
		in the sibling
		<code>.ts</code>
		— no <code>@</code> files): <code>admin/login/+page.ts</code> with
		<code>layout = false</code>
		renders bare; <code>'admin'</code> keeps wrappers down to
		<code>admin</code>; <code>true</code> pins the full chain back on. Composition-only — skipped
		wrappers' <code>@&#91;load]</code>/<code>@&#91;before]</code>/<code>@&#91;after]</code>
		still run. Navigations sharing wrappers keep the common prefix mounted (SvelteKit-style: no
		<code>onMount</code>/<code>onDestroy</code> re-run, DOM/scroll survive); param-only navigations
		mount nothing. All loads re-run on every navigation; only mounting is diffed. Scroll is
		window-only: plain links scroll to top, <code>...-noscroll</code> keeps position, hashes scroll
		to anchors, back/forward restores the window position.
	</li>
</ul>

<h2 class="text-2xl font-bold mt-8">Rendering</h2>
<ul class="list-disc list-inside opacity-80 space-y-1 mt-2 text-sm">
	<li>
		SSR is runtime-only (embedded QuickJS / sidecar), 50ms + 16MB budgets, optional strict failures
		instead of SPA fallback. SSG is additive (<code>prerender.entries</code>).
	</li>
	<li>
		Per-route <code>ssr = false</code> (SPA shell, async universal load client-side) and
		<code>csr = false</code>
		(SSR HTML only — the client mount/hydrate is a no-op). Independent corners, same sibling
		<code>.ts</code>
		carrier.
	</li>
	<li>
		Per-page <code>prerender = true | false | 'auto'</code> (leaf wins, else nearest explicit
		wrapper, else global <code>prerender.entries</code>).
	</li>
	<li>
		Service worker opt-in + offline fallback; ordinary API/SSE requests stay network-only. Explicit
		mutations can use the <a class="link" href="/guide/offline">persistent offline outbox</a>.
		<a class="link" href="/guide/isr">Native ISR</a>
		caches public HTML and regenerates it in the background with atomic replacement.
		<a class="link" href="/guide/images">Build-time images</a>
		produce resized WebP variants and <code>#app/images</code> metadata.
	</li>
	<li>
		<code>serializedHeaders = [...]</code>
		allowlists which load-envelope headers land on the HTML navigation (<code>Set-Cookie</code>
		untouched, <code>Location</code> always passes). Per-route
		<code>RouteId</code>
		+ <code>Params</code> types (the SvelteKit route-type analogy). Per-route
		<code>limits</code>
		override the global hardening knobs (single binary, no regions/runtime).
	</li>
</ul>

<h2 class="text-2xl font-bold mt-8">Errors & platform</h2>
<ul class="list-disc list-inside opacity-80 space-y-1 mt-2 text-sm">
	<li>
		Directory <code>+error.svelte</code> boundaries inherit through physical ancestry, with matching
		server/client selection and parent fallback. <code>handleFetch(hook)</code> intercepts stub
		fetches (auth headers/retries).
	</li>
	<li>
		Aliases are <code>#routes / #lib</code> (hash style).
		<code>$app/stores|state|navigation</code>
		adapt Swelte state and navigation. Compatibility mode also supplies
		<code>$app/forms</code>; <code>$env/*</code> is unsupported.
	</li>
	<li>Single artifact: <code>dist/server</code> + <code>dist/</code>. No Node at runtime.</li>
</ul>
<h2 class="text-2xl font-bold mt-8">Opt-in page compatibility</h2>
<p class="opacity-80 mt-2">
	<code>swelte.compat: 'sveltekit'</code>
	enables nested data/form props, request-local SSR page state, reactive <code>$app/state</code>,
	and the forms callback adapter.
	<code>swelte.actionQuery: 'legacy'</code>
	opts back into legacy <code>?save</code> action parsing. See
	<a href="/guide/lifecycle" class="link">page lifecycle</a>
	and
	<a href="/guide/forms" class="link">forms</a>
	for hydration, invalidation and mutation behavior.
</p>
<DocsNav
	next={{ href: '/versus', label: 'Versus' }}
	related={[{ href: '/guide/rpc', label: 'RPC & routes' }]}
/>
