// Swelte isomorphic lib. Same V compiles to native + browser WASM
// (C backend `-os wasm32_emscripten` + Emscripten).
// Importable from `#lib/crypto/hash.v`; local WASM call, no fetch.
module crypto

pub struct HashArgs {
pub:
	input string
}

@[rpc]
pub fn hash_string(args HashArgs) string {
	return 'hash(' + args.input + ')'
}
