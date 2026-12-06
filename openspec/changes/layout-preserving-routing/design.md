# Design

## Context

See proposal.md — Why. Current router (`engine/core/src/vite/client-router.ts`, emitted `.swelte/routes.js`):
`mountSwelteRoute()` builds the full chain leaf-first into a detached div (`page` + every wrapper with a `children` snippet closing over an inner div), then atomically swaps `#app` content and `unmount()`s the old roots (`L419-L491`). `__teardownMounted()` clears `__levelProps`. There is no per-level identity: shared wrappers remount on every `goto()`. `gotoOptsFor()` parses `data-svelte(kit|te)-noscroll` but nothing reads `opts.noscroll`. Hydration (`hydrateSwelteRoute`) builds a nested `hydrate()` tree that must agree with any new mount structure. `createProps()` (`app/props.svelte.js`) returns `$state(value)` so in-place `delete`+`Object.assign` inside `flushSync` preserves reactivity (already used by the `refresh` fast path, `L761-L773`).

## Goals / Non-Goals

**Goals:**
- Stable per-level instances for the common prefix; suffix-only mount/unmount; in-place prop patch for survivors.
- Explicit window scroll policy; layout-inner scroll never touched.
- Same structure from hydration and navigation.

**Non-Goals:**
- Skipping `load` re-runs for unchanged layouts (all `UNIVERSAL[mod]` re-run; only mounting is diffed).
- View transitions, scroll-anchoring beyond window/hash, focus management.
- SSR output changes.

## Decisions

1. **Chain identity = `[...wrapperMods, mod]` compared by mod string + resolved component.**
   Rationale: `wrapperMods` already post-cut (`layout=false/'dir'`), so the diff respects cuts; comparing resolved comps guards chunk re-resolution. Alternative (route-id prefix) breaks on cuts — rejected.
2. **Persistent per-level outlet nodes instead of closure-over-detached-div snippets.**
   Each mounted wrapper gets a stable outlet anchor in its DOM; navigation swaps only inside the deepest surviving outlet. Rationale: current `snip = anchor.before(inner)` forces rebuild; SvelteKit-style nesting needs addressable slots. Alternative (keep detached build, keyed remount) preserves no DOM — rejected.
3. **Prop patch = `refresh` pattern generalised (`delete` stale keys + `Object.assign` in `flushSync`).**
   Rationale: proven in-tree, keeps `children` snippet identity for survivors. Alternative (replace props object) breaks `$state` linkage — rejected.
4. **All loads re-run, mounts diffed.**
   `__prepareData` runs for every level; only instances are reused. Rationale: correctness first — stale layout data is worse than a redundant fetch; skip-optimisation can come later with `depends` tracking.
5. **Scroll: window-only, explicit.**
   `__navigateToInner`: hash → `getElementById` scroll; `opts.noscroll` → nothing; else `window.scrollTo(0,0)`; `popstate` → `history.scrollRestoration='manual'` + restore from snapshot. Router never queries layout-inner scrollables. Alternative (capture/restore all scrollables) is fragile — rejected.
6. **Errors cut at the boundary.**
   On `errorProps.error` or resolve failure, keep levels below the `selectErrorBoundaries()` cut, unmount from the cut down, mount boundary tree into that outlet.

## Risks / Trade-offs

- [Risk] Outlet restructure breaks hydration agreement → Mitigation: `hydrateSwelteRoute` builds the identical per-level outlet chain; add mismatch fallback to full mount (already exists).
- [Risk] Svelte `children` snippet identity across navigations → Mitigation: survivors keep their props object; only the deepest survivor's `children` is re-pointed to the new suffix host.
- [Risk] `onMount` no longer re-fires in preserved layouts (e.g. docs-site `currentPath` tracking via click listener stays, but per-page setup in layouts breaks) → Mitigation: documented behaviour change; layouts must use `$effect`/guards, not mount, for per-navigation work.
- [Risk] `await_reactivity_loss` overlap the atomic-swap comment guards against (`L472-L477`) → Mitigation: teardown-then-mount ordering inside one `flushSync` preserved for the suffix swap.
