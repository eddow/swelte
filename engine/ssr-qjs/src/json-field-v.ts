// Adapter-owned sidecar envelope parser (moved out of the core template so
// core-only builds stay notice-free). Prepended by the `patch:swelte_render_detailed`
// body via string concat (no template-literal escaping issues).
export const SWELTE_JSON_FIELD_V =
	"fn swelte_json_field(body string, key string) string {\n\tneedle := '\"' + key + '\":\"'\n\tstart := body.index(needle) or { return '' }\n\tmut i := start + needle.len\n\tmut out := ''\n\tfor i < body.len {\n\t\tc := body[i]\n\t\tif c == `\\\\` && i + 1 < body.len {\n\t\t\tn := body[i + 1]\n\t\t\tif n == `\"` {\n\t\t\t\tout += '\"'\n\t\t\t} else if n == `n` {\n\t\t\t\tout += '\\n'\n\t\t\t} else if n == `\\\\` {\n\t\t\t\tout += '\\\\'\n\t\t\t} else {\n\t\t\t\tout += n.ascii_str()\n\t\t\t}\n\t\t\ti += 2\n\t\t\tcontinue\n\t\t}\n\t\tif c == `\"` {\n\t\t\tbreak\n\t\t}\n\t\tout += c.ascii_str()\n\t\ti++\n\t}\n\treturn out\n}"
