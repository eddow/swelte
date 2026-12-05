// WASM demo: isomorphic lib call served by the frontend Emscripten bundle.
module wasm_page

@[get]
pub fn wasm_hint(req SwelteRequest) string {
	_ = req
	return 'wasm: hash_string via #lib'
}
