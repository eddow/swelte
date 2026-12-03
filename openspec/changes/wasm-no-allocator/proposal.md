# WASM linear memory has no allocator: bump-pointer malloc, no free, no growth

## Status

Proposed. V 0.5.2 vendored at `engine/vvm/versions/v0.5.2`.

## Summary

Every `#lib/*.v` module compiled with `v -b wasm -os browser` ships
with a bump-pointer heap that can only move forward, on a WASM memory
that the allocator never grows. This is not a tunable limit. It is a broken
allocator contract: any program whose *transient garbage* (not live
data) exceeds the initial page count traps with `memory access out of
bounds`, deterministically, on code that is correct, tested, and green
natively.

Found via the inscripted game: `src/lib/sim.v` (4249 lines, pure-string
simulation core) passes `v test` 25/25 and `svelte-check` clean, emits
`sim.wasm` with no build error, then traps on the *first* browser call
(`sim_tick('')`, `sim_list('')`) -- empty game, no golems, no scripts,
no movement. Minimal repros below prove the pattern.

## The three facts

### 1. The shelf is fixed at N pages and never grows

`vlib/v/gen/wasm/mem.v:920-933`:

```v
page_boundary := calc_align(g.data_base + g.pool.buf.len, 64 * 1024)
preallocated_pages := page_boundary / (64 * 1024)
...
g.mod.assign_memory('memory', true, u32(preallocated_pages), none)
```

Small programs get 1 page (64KB). The generated allocator never calls `memory.grow` --
the opcode binding exists (`vwasm_memory_grow` in
`vlib/builtin/wasm/builtin.v`) but V's own `malloc` never invokes it,
and neither does Swelte's `swelte_alloc` template
(`engine/core/src/vite/wasm.ts`, `compileLibWasm`) or the
`__swelteWasmCall` loader (`engine/core/src/sdk.ts:loadWasm`).

### 2. malloc is one-way, free is a no-op

`vlib/builtin/wasm/alloc.v` (vendored, verbatim):

```v
// Shitty `sbrk` basic `malloc` and `free` impl
// TODO: implement pure V `walloc` later
__global g_heap_base = usize(vwasm_heap_base())

pub fn malloc(n isize) &u8 {
    ...
    res := g_heap_base
    g_heap_base += usize(n)
    return &u8(res)
}

// free allows for manually freeing memory allocated at the address `ptr`.
// currently does not free any memory.
pub fn free(ptr voidptr) {
    _ := ptr
}
```

The heap pointer never moves backward. Every dead string stays dead on
the shelf.
### 3. string + always buys a new box

`vlib/builtin/wasm/string.v`:

```v
pub fn (s string) + (other string) string {
    ...
    total_len := s.len + other.len
    result_ptr := unsafe { malloc(total_len) }  // new box, old boxes leak
    unsafe {
        vmemcpy(result_ptr, s.str, s.len)
        vmemcpy(result_ptr + s.len, other.str, other.len)
    }
    return string{ str: result_ptr, len: total_len }
}
```

Loop-carried concatenation is therefore quadratic in *transient*
allocation:

```v
mut out := ''
for i < 600 {
    out = out + 'x'   // costs 1+2+...+600 ~= 180KB of dead boxes
    i++
}
```

Measured on `v -b wasm -os browser` (V 0.5.2, Node 26):

| case | result |
|---|---|
| `escape('x'*100)` | ok |
| `escape('x'*500)` | TRAP: memory access out of bounds |
| `return s + s`, 1000B in | ok (single concat, no loop) |
| `for i < 300 { out = out + 'x' }` | ok |
| `for i < 600 { out = out + 'x' }` | TRAP |
| 30-operand `s + '1' + '2' + ...` in one expression | TRAP |
| 15-operand chain split across nested fns | ok |

`sim.v` does all three fatal shapes: `sim_starter_body()` is a 14-part
`c0 + c1 + ...` (~3KB), `sim_lib_enc` loop-concats over the body,
`sim_render` loop-concats 61 tiles + 3 golems (~5KB JSON). First call
already exceeds 64KB of garbage. Trap. Empty game.

## Why this is a conceptual fuckup, not a limit

- The failure mode is **silent at build, green at native test, fatal at
  runtime**. `v test src/lib/` runs the C backend with gigabytes and a
  real free. The WASM backend compiles the same source to a different
  machine with different memory semantics and no error, no warning, no
  size estimate.
- Swelte's WASM docs (`wasm.ts:WASM_KNOWN_BROKEN = strings/math/
  crypto/json`) already lint *imports* that the backend cannot handle.
  Loop-concatenation is the same class of known-broken and gets no
  lint, no doc, no runtime guard.
- The SDK reads the trap as `SwelteRpcError(status 0)` (`sdk.ts`), the
  game client catches it per-call (`wasm-engine.ts:report`), and the UI
  renders "nothing here yet". Three layers each behave correctly and
  the user sees an empty game with zero actionable signal.
## Required correction

**Acceptance principles:** No Swelte-imposed heap allowance or preset page
count may determine whether an otherwise valid program works. Increasing
such an allowance only moves the failure point and is not a solution.
WASM can still report genuine out-of-memory when the host cannot satisfy
an allocation. Every allocation must have an owner and a release point:
temporary memory is freed when the operation ends, retained state is freed
when its owner releases or replaces it, and freed storage is reusable.
There must be no permanently condemned memory after its value dies.

### 1. Restore a real allocator contract

The vendored WASM allocator must check allocation size and arithmetic for
overflow, grow linear memory on demand when needed, and fail explicitly if
the host cannot provide memory. Growth is capacity management, not the fix
by itself. Dead allocations must become reusable: implement and test `free`/reallocation
semantics compatible with the V builtin's actual callers, or adopt a
verified allocator that provides them. Determine ownership of V strings,
arrays, and temporary values before choosing the implementation. A
`memory.grow` loop on today's bump pointer still leaks and does not close
this change.

Carry the fix in the pinned VVM toolchain until an upstream release
contains it. Verify the compiled WASM, not just native V tests.

### 2. Define and enforce the JS ↔ WASM ownership boundary

`__swelteWasmCall` currently allocates input bytes, input descriptors,
and a string return descriptor on every call, then releases none of them.
Define which side owns each buffer and the lifetime of returned strings.
Expose a safe deallocation entry point if the JS caller owns those buffers,
and release them in `finally` after decoding. Do not free data still owned
by V or retained across calls. Repeated calls with bounded inputs and
outputs must reach a stable retained memory footprint. Intentional persistent
V state must remain valid while owned, and must be released when deleted,
replaced, or when the instance is disposed.

### 3. Make failures visible and recoverable

Distinguish allocator OOM, other WASM traps, fetch failures, and unknown
exports in the SDK error envelope. Include function name, argument byte
sizes, and current memory pages for traps. Do not invoke a registered
fallback after a function that exists has trapped; fallback is only for
an unavailable module/export where explicitly intended. Evict a rejected
load promise so a transient fetch or instantiation failure can be retried.
Validate returned pointer and length against current memory bounds, and
remove the hard coded 16 MiB return limit unless a product-level limit is
separately justified and specified.

### 4. Verify the portable subset at the WASM boundary

Test loop-carried concatenation and long expression chains as allocator
regressions, including many repeated calls. Cover both `compileLibWasm`
and npm V module WASM output. Document the real supported subset and
allocator behavior. A source lint for string concatenation is optional
diagnostic help; it cannot substitute for correct allocation and must not
reject valid programs merely because they concatenate strings.

## Repro

```bash
cat > /tmp/vcase.v <<'EOF'
module main

@[export: 'swelte_alloc']
pub fn swelte_alloc(n int) &u8 {
    return unsafe { malloc(if n <= 0 { 1 } else { n }) }
}

pub fn casefn() string {
    mut out := ''
    mut i := 0
    for i < 600 {
        out = out + 'x'
        i++
    }
    return out
}
EOF
v -b wasm -os browser -o /tmp/vcase.wasm /tmp/vcase.v
# call main.casefn(rp) from node with swelte_alloc ABI -> TRAP
```

Full inscripted repro: `sim_tick('')` / `sim_list('')` on
`.swelte/dev/sim.wasm` trap; `sim_json_escape('hi')` and
`sim_stub_snapshot(0,0)` (single-expression, bounded) succeed.

## Scope

- `engine/core/src/sdk.ts` (ABI ownership, cleanup, errors, retry)
- `engine/core/src/vite/wasm.ts` (ABI exports and regression coverage)
- Vendored VVM allocator and its builtin callers
- Docs: WASM page for `#lib/*.v` authors
