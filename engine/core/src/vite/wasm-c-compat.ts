/**
 * V 0.5.2 C output assumes pointers below 64 KiB are invalid. WebAssembly
 * data segments may contain valid literals there. This is a frontend-only
 * correction applied to generated C before Emscripten sees it.
 *
 * The exact-shape assertions deliberately force review on a V upgrade.
 */
export function adaptVCForEmscripten(code: string): string {
	const guards: [string, string, string, number][] = [
		[
			'n == 0 || ((u64)(dest)) <= 0xFFFF || ((u64)(const_src)) <= 0xFFFF',
			'n == 0 || dest == 0 || const_src == 0',
			'dest',
			2,
		],
		[
			'n == 0 || ((u64)(const_s1)) <= 0xFFFF || ((u64)(const_s2)) <= 0xFFFF',
			'n == 0 || const_s1 == 0 || const_s2 == 0',
			'0',
			1,
		],
		['n == 0 || ((u64)(s)) <= 0xFFFF', 'n == 0 || s == 0', 's', 1],
	]
	for (const [guard, replacement, returned, expected] of guards) {
		const original = `\tif (${guard}) {\n\t\treturn ${returned};\n\t}`
		const count = code.split(original).length - 1
		if (count !== expected) {
			throw new Error(
				`V C memory guard changed (${count}/${expected} matches); review the frontend Emscripten transform`
			)
		}
		const patched = `\t#if defined(CUSTOM_DEFINE_emscripten)\n\t{\n\t\tif (${replacement}) {\n\t\t\treturn ${returned};\n\t\t}\n\t}\n\t#else\n\t{\n\t}\n\t#endif`
		code = code.replaceAll(original, patched)
	}
	return code
}
