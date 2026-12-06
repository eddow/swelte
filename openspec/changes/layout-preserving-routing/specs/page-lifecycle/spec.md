# Spec Delta

## ADDED Requirements

### Requirement: Preserve shared layout prefix on navigation

Client-side navigations between routes sharing leading wrapper/page modules SHALL keep those component instances mounted and update only the changed suffix, preserving layout-local state and inner DOM (including scroll positions).

#### Scenario: Switch sections under one layout

- **WHEN** the user navigates from `/guide/rpc` to `/guide/types` (both wrapped by the root `+route.svelte`)
- **THEN** the `+route.svelte` instance stays mounted (no `onDestroy`/`onMount` re-run, `$state` kept, `aside` scroll position kept) and only the leaf page swaps

#### Scenario: Param-only navigation mounts nothing

- **WHEN** the user navigates from `/users/42` to `/users/7` with the same route chain
- **THEN** no component mounts or unmounts; only props/data update in place

### Requirement: Navigation scroll behaviour

The router SHALL implement explicit scroll semantics: normal navigations scroll the window to the top, hash links scroll to the anchor, navigations marked `data-svelte(kit|te)-noscroll` keep the window position, and layout-inner scroll containers are never touched by the router.

#### Scenario: Section switch resets window, keeps menu

- **WHEN** the user clicks a menu link to another section with scrolled window and scrolled sidebar
- **THEN** the window scrolls to top while the sidebar keeps its scroll position

#### Scenario: Noscroll anchor navigation

- **WHEN** a link carries `data-swelte-noscroll` (or the SvelteKit alias)
- **THEN** the window keeps its scroll position after navigation

#### Scenario: Back button restores window position

- **WHEN** the user goes back/forward via `popstate`
- **THEN** the window scroll position is restored and layout-inner scroll containers are untouched
