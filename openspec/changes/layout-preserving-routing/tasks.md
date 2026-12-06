# Tasks

## 1. Router prefix-diff core

- [ ] 1.1 Track mounted chain `[{mod, comp, props, instance}]` in emitted `routes.js` and compute `commonPrefix(oldChain, newChain)` by mod + resolved component; verify with a unit test on the chain-diff helper covering shared wrapper, param-only, and disjoint routes.
- [ ] 1.2 Implement suffix-only mount/unmount in `mountSwelteRoute` with stable per-level outlets and in-place prop patch (`delete` + `Object.assign` in `flushSync`) for survivors; verify `examples/docs-site` `/guide/rpc → /guide/types` keeps the `+route.svelte` instance (no `onDestroy`/`onMount`) and `aside.menu` scroll position.
- [ ] 1.3 Re-run all `UNIVERSAL[mod]` loads via `__prepareData` on every navigation while reusing survivor instances; verify leaf + layout data both update on a navigation that preserves the layout (codegen-shape coverage for the emitted path).
- [ ] 1.4 Align `hydrateSwelteRoute` to build the identical per-level outlet chain with full-mount fallback on mismatch; verify cold load + first client navigation agree (no hydration-fallback event).

## 2. Scroll semantics

- [ ] 2.1 Read `opts.noscroll` in `__navigateToInner` and implement window-only policy (hash anchor / noscroll-keep / default top), never touching layout-inner scrollables; verify `data-swelte-noscroll` keeps window position and plain `goto` resets it.
- [ ] 2.2 Set `history.scrollRestoration='manual'` and restore window position on `popstate`; verify back/forward restores window scroll while the docs menu keeps its own position.

## 3. Errors and guards

- [ ] 3.1 Cut error renders at the `selectErrorBoundaries()` boundary (keep levels above, remount from cut into its outlet); verify a leaf error under a layout keeps the layout mounted.
- [ ] 3.2 Keep `beforeNavigate`/`afterNavigate` ordering (`__runGuards`) and `page`/`navigating` store publishes identical for preserved vs. fresh mounts; verify with the existing `examples/something` router e2e (`/router*`).

## 4. Integration

- [ ] 4.1 Extend `engine/core/src/codegen-shape.test.ts` (route-emission assertions) and router e2e for prefix preservation, scroll policy, and param-only zero-mount; verify full core test suite passes.
- [ ] 4.2 Document the behaviour change (layouts stay mounted; use `$effect`/guards, not `onMount`, for per-navigation work) in `openspec/specs/page-lifecycle/reference.md` and the docs-site lifecycle guide; verify docs render and examples pass.
