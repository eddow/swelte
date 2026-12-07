# Proposal

## Why

Client-router navigations (`goto()` / `<a href>`) unmount the entire route tree — page plus all `+route.svelte` wrappers — and mount a fresh tree, even when source and destination share the same wrappers. Layout `$state`, `onMount` effects, and inner DOM scroll (e.g. the docs-site `aside.menu`) are destroyed on every section switch, so the menu jumps back to `y=0`. SvelteKit keeps shared layouts alive; Swelte should too.

## What Changes

- Client router diffs the old vs. new route chain (`[...wrapperMods, pageMod]`) and keeps the longest common component prefix mounted; only the changed suffix unmounts/mounts.
- Preserved levels update props in place (`delete` + `Object.assign` inside `flushSync`, reusing the existing `refresh` fast-path pattern) so `onMount`/`onDestroy` do not re-fire and DOM nodes (incl. scroll) survive.
- Scroll semantics become explicit: honour `data-svelte(kit|te)-noscroll` (currently parsed but ignored), scroll window to top on normal navigations, scroll to `#hash` anchors, leave layout-inner scroll untouched, respect `history.scrollRestoration` on `popstate`.
- `mountSwelteRoute`, `__navigateToInner`, `hydrateSwelteRoute` produce/share the same per-level addressable outlet structure so hydration and navigation agree.
- Same-mod param navigations (e.g. `/users/[id]`: `42 → 7`) become zero-mount prop patches.
- Error boundaries cut only up to the selected boundary instead of tearing down everything.

## Capabilities

### New Capabilities
<!-- none: behaviour extends an existing capability -->

### Modified Capabilities

- `page-lifecycle`: navigations across routes sharing wrappers SHALL preserve the common layout prefix (component instances, local state, DOM/scroll) and update only the changed suffix; scroll behaviour on navigation becomes specified.

## Impact

- Affected code: `engine/core/src/vite/client-router.ts` (emitted `.swelte/routes.js`: `mountSwelteRoute`, `__navigateToInner`, `hydrateSwelteRoute`, `__teardownMounted`, `__levelProps`, `__publish`), `engine/core/src/codegen-shape.test.ts` + router e2e coverage in `examples/something` / `examples/tests`.
- No SSR/V-dispatcher changes; SSR HTML shape unchanged.
- Behaviour change: layout components no longer re-run `onMount`/transitions on navigations that keep them; window scroll now resets to top on `goto` (previously accidental).
