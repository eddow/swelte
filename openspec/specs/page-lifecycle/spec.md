# Page lifecycle specification

## Purpose

Preserve guarded page loads, nested state and mutation outcomes across SSR and navigation.

See the [reference guide](reference.md) for detailed interfaces, examples and implementation notes.

## Requirements

### Requirement: Guarded load order

Page requests SHALL execute applicable guards and loads root-first, preserve wrapper-level data and encode redirect/error outcomes consistently.

#### Scenario: Guarded load order behavior

- **WHEN** a nested page has parent and leaf loads
- **THEN** the page envelope preserves their ordered levels and final merged data

### Requirement: Hydrate initial state

SSR SHALL serialize escaped public page state and the browser SHALL hydrate that state without an initial refetch or default-props pass.

#### Scenario: Hydrate initial state behavior

- **WHEN** initial data contains HTML-significant characters
- **THEN** the inert JSON is escaped and hydration receives the same data

### Requirement: Refresh mounted data

Active-page invalidation SHALL await the applicable refresh and update mounted props while preserving component state.

#### Scenario: Refresh mounted data behavior

- **WHEN** a current load dependency is invalidated
- **THEN** the refresh updates page data without discarding unrelated component state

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
