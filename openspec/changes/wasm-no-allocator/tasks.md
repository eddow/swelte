# Tasks

## 1. Establish failing WASM regressions

- [ ] Reproduce the 600-iteration concatenation failure with the pinned V 0.5.2 WASM compiler. Record initial pages and allocation behavior.
- [ ] Add tests for repeated bounded RPC calls, string argument and return ownership, and a long concatenation expression. Assert stable retained memory after warmup and reuse of released storage; passing only because a larger initial memory was provided is a failure.
- [ ] Cover both local `#lib/*.v` and npm V WASM compilation paths.

## 2. Repair the pinned VVM allocator

- [ ] Audit V WASM builtin allocation callers and establish their ownership and alignment requirements.
- [ ] Implement checked allocation, on-demand memory growth, reusable freed blocks, and explicit host OOM behavior in the pinned toolchain. Do not introduce a preset heap allowance or page budget. Verify `free` and any required reallocation path actually reuse storage.
- [ ] Run native and WASM allocator tests, including fragmentation, overflow, exhausted growth, and repeated transient string work. Keep the patch in VVM until an upstream release includes the fix.

## 3. Repair the JS ↔ WASM ABI lifetime

- [ ] Define ownership for input bytes, input descriptors, return descriptors, and returned string data. Export a deallocator where JS owns allocations; release them in `finally` after decoding.
- [ ] Test many bounded calls against one cached instance and confirm retained memory stabilizes. Test that persistent V state remains valid while owned and its allocations become reusable after deletion, replacement, or instance disposal.
- [ ] Validate return pointer and length against current memory bounds; remove the hard coded 16 MiB return limit unless a separately specified product limit requires it.

## 4. Report failures accurately

- [ ] Distinguish allocator OOM, other traps, fetch failures, and unknown exports. Include function name, argument byte sizes, and current pages in trap diagnostics.
- [ ] Do not run a registered fallback after an existing WASM export traps. Test that trap behavior.
- [ ] Evict rejected load promises so a transient load failure can recover at the same URL.

## 5. Document and validate

- [ ] Document the supported WASM subset and memory ownership contract for `#lib/*.v` authors. Treat concatenation lint as optional diagnostic guidance, not a correctness restriction.
- [ ] Verify `sim_tick('')` and `sim_list('')` with the inscripted repro and repeated browser calls, without loader pre-growth.
- [ ] Run `openspec validate wasm-no-allocator --strict` and the relevant WASM test suite.
