# WASM library runtime specification

## Purpose

Browser execution of universal V libraries with reclaimable memory, demand-driven capacity, explicit JS/WASM buffer ownership, and diagnosable failures.

## Requirements

### Requirement: Frontend universal V modules use reclaimable Wasm memory

The frontend build SHALL compile local and universal npm V modules through V's C backend and Emscripten with a garbage collected V heap. The native backend build SHALL retain its existing toolchain. The frontend runtime SHALL permit demand driven Wasm memory growth without a Swelte imposed allocation allowance.

#### Scenario: Repeated temporary allocations

- **WHEN** a browser calls a V function that creates temporary strings thousands of times
- **THEN** unreachable allocations are reclaimed and the heap becomes reusable while reachable V state remains valid

#### Scenario: Large valid allocation

- **WHEN** a V function requests an allocation larger than the initial Wasm memory
- **THEN** linear memory grows on demand and the function completes if the host can supply memory

### Requirement: Browser calls have an owned and checked ABI

The generated browser stubs and runtime SHALL exchange supported integer, boolean, void, and string values through the Emscripten exports. JS-owned descriptors SHALL be released after every call, including failure. String bytes passed to V SHALL be allocated in the V-managed heap so V may retain them. Returned string bounds SHALL be checked against current memory size without a fixed Swelte length cap.

#### Scenario: String call and return

- **WHEN** a browser passes a string to a V export and receives a string
- **THEN** the returned bytes match the V result, temporary JS-owned descriptors are released, and V-owned data remains subject to V's memory lifecycle

#### Scenario: Invalid string descriptor

- **WHEN** an export returns a pointer or length outside current Wasm memory
- **THEN** the browser call fails with a diagnostic that identifies the function

### Requirement: Browser Wasm failures are diagnosable and recoverable

The browser runtime SHALL distinguish module load failures, missing exports, allocation failures, and other traps. It SHALL include the function, argument byte sizes, and current memory pages in call failure diagnostics. A trap in an existing export SHALL NOT invoke a registered fallback. A failed module load SHALL be removable from the cache so a later call can retry the same URL.

#### Scenario: Existing export traps

- **WHEN** an existing V export traps during a browser call
- **THEN** the call fails with its trap diagnostic and does not run a fallback

#### Scenario: Transient load failure

- **WHEN** the first load of a module URL fails and a later load succeeds
- **THEN** the later browser call uses the successfully loaded module
