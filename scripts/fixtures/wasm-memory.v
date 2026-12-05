module main

__global saved = ''

@[export: 'swelte_alloc']
pub fn swelte_alloc(n int) &u8 {
	return unsafe { malloc(if n <= 0 { 1 } else { n }) }
}

@[export: 'casefn']
pub fn casefn() string {
	mut out := ''
	mut i := 0
	for i < 600 {
		out = out + 'x'
		i++
	}
	return out
}

@[export: 'first_char']
pub fn first_char() int {
	s := casefn()
	return int(s[0])
}

@[export: 'save_state']
pub fn save_state() int {
	saved = casefn()
	return saved.len
}

@[export: 'read_state']
pub fn read_state() string {
	return saved
}

@[export: 'clear_state']
pub fn clear_state() int {
	saved = ''
	return 0
}

@[export: 'long_chain']
pub fn long_chain() string {
	return 'a' + 'b' + 'c' + 'd' + 'e' + 'f' + 'g' + 'h' + 'i' + 'j' + 'k' + 'l' + 'm' + 'n' + 'o' + 'p' + 'q' + 'r' + 's' + 't' + 'u' + 'v' + 'w' + 'x' + 'y' + 'z'
}

@[export: 'large_alloc']
pub fn large_alloc(n int) int {
	bytes := []u8{len: n, init: 120}
	return int(bytes[0]) + int(bytes[n - 1])
}

@[export: 'echo']
pub fn echo(input string) string {
	return input
}

@[export: 'add']
pub fn add(a int, b int) int {
	return a + b
}
