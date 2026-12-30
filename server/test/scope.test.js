// Which variables are visible at the cursor, doesn't need the compiler.
const test = require('node:test')
const assert = require('node:assert/strict')
const { findScope } = require('../out/completionContext')

/** `¦` is the cursor */
function scopeAt(code, gen2) {
	const pos = code.indexOf('¦')
	assert.ok(pos >= 0, 'no cursor in the test code')
	return findScope(code.substring(0, pos), gen2)
}

function check(gen2, cases) {
	for (const [name, code, expected, className = ''] of cases) {
		test(`${gen2 ? 'gen2' : 'gen1'}: ${name}`, () => {
			const scope = scopeAt(code, gen2)
			assert.deepEqual(scope.variables.map(it => it.name).sort(), [...expected].sort())
			assert.equal(scope.className, className)
		})
	}
}

check(true, [
	// functions
	['arguments and locals', 'def a(x : int; y : float) {\n\tlet z = 1\n\t¦', ['x', 'y', 'z']],
	['unfinished word', 'def a(value : int) {\n\tval¦', ['value']],
	['default values and generic types', 'def a(x : int = 5; var y : table<string; array<int>>&) {\n\t¦', ['x', 'y']],
	['annotated arguments', 'def a(x, y : int; @anno z : int) {\n\t¦', ['x', 'y', 'z']],
	['arguments of another function are hidden', 'def a(x : int) {\n\tlet z = 1\n}\ndef b(q : int) {\n\t¦', ['q']],
	['short function', 'def a(x : int) => ¦', ['x']],
	['after a short function', 'def a(x : int) => x + 1\ndef b() {\n\t¦', []],
	['globals', 'let G = 1\nvar H : int\ndef a() {\n\t¦', ['G', 'H']],
	['local hides global', 'let x = 1\ndef a(x : float) {\n\t¦', ['x']],
	// let
	['variable is hidden in its own initializer', 'def a() {\n\tlet z = foo(1,\n\t\t¦', []],
	['several variables', 'def a() {\n\tlet p = 1, q = 2\n\t¦', ['p', 'q']],
	['tuple', 'def a() {\n\tlet (p, q) = t\n\t¦', ['p', 'q']],
	['inscope', 'def a() {\n\tvar inscope p <- f()\n\t¦', ['p']],
	['assume', 'def a() {\n\tassume p = b.c\n\t¦', ['p']],
	['inside of a let block', 'def a() {\n\tlet {\n\t\tp = 1\n\t\tq = ¦', ['p']],
	['after a local let block', 'def a() {\n\tlet {\n\t\tp = 1\n\t\tq : int = 2\n\t}\n\t¦', ['p', 'q']],
	['after an inline let block', 'def a() {\n\tlet { p = 1; q = 2 }\n\t¦', ['p', 'q']],
	['let block of a closed block', 'def a() {\n\tif (c) {\n\t\tlet {\n\t\t\tp = 1\n\t\t}\n\t}\n\t¦', []],
	['after a global let block', 'let {\n\tA = 1\n\tB : int = 2\n}\ndef a() {\n\t¦', ['A', 'B']],
	// blocks
	['closed block', 'def a() {\n\tif (true) {\n\t\tlet i = 1\n\t}\n\t¦', []],
	['else', 'def a() {\n\tif (c) {\n\t\tlet p = 1\n\t} else {\n\t\t¦', []],
	['for', 'def a() {\n\tfor (i, j in range(3), arr) {\n\t\t¦', ['i', 'j']],
	['for with a tuple', 'def a() {\n\tfor ((k, v) in t) {\n\t\t¦', ['k', 'v']],
	['closed for', 'def a() {\n\tfor (i in range(3)) {\n\t\tpass\n\t}\n\t¦', []],
	['comprehension', 'def a() {\n\tlet r <- [for (x in range(3)); ¦', ['x']],
	['closed comprehension', 'def a() {\n\tlet r <- [for (x in range(3)); x * 2]\n\t¦', ['r']],
	['block captures locals', 'def a(o : int) {\n\tfoo() $(b : int) {\n\t\t¦', ['b', 'o']],
	['closed block argument', 'def a(o : int) {\n\tfoo() $(b : int) {\n\t\tpass\n\t}\n\t¦', ['o']],
	['short block', 'def a(o : int) {\n\tfoo($(b) => ¦', ['b', 'o']],
	['after a short block', 'def a(o : int) {\n\tfoo($(b) => b + 1, ¦', ['o']],
	['lambda with capture', 'def a(o : int) {\n\tlet l <- @ capture(= o) (b : int) : int {\n\t\t¦', ['b', 'o']],
	['function pointer has no locals', 'var g = 1\ndef a(o : int) {\n\tlet l = @@(b : int) : int {\n\t\t¦', ['b', 'g']],
	// structures
	['method', 'class C {\n\tf : int\n\tdef m(x : int) {\n\t\t¦', ['self', 'x'], 'C'],
	['after a class', 'class C {\n\tf : int\n\tdef m(x : int) {\n\t\tpass\n\t}\n}\ndef a() {\n\t¦', []],
	['fields are not variables', 'struct S {\n\tf : int\n}\ndef a() {\n\t¦', []],
	['constructor arguments', 'def a(x : int) {\n\tlet s = Foo(\n\t\ta = 1,\n\t\tb = ¦', ['x']],
	// lexer
	['string interpolation', 'def a(x : int) {\n\tprint("{¦', ['x']],
	['braces in strings and comments', 'def a(x : int) {\n\tprint("\\{ {x} }")\n\t// }\n\t/* } */\n\t¦', ['x']],
])

check(false, [
	['arguments and locals', 'def a(x : int)\n    let y = 1\n    ¦', ['x', 'y']],
	['blank lines', 'def a(x : int)\n    let y = 1\n\n    ¦', ['x', 'y']],
	['arguments of another function are hidden', 'def a(x : int)\n    let y = 1\ndef b(z : int)\n    ¦', ['z']],
	['out of the function', 'def a(x : int)\n    let y = 1\n¦', []],
	['inside of if', 'def a(x : int)\n    if x > 1\n        let y = 1\n        ¦', ['x', 'y']],
	['after if', 'def a(x : int)\n    if x > 1\n        let y = 1\n    ¦', ['x']],
	['for', 'def a()\n    for i in range(3)\n        ¦', ['i']],
	['after for', 'def a()\n    for i in range(3)\n        pass\n    ¦', []],
	['block', 'def a(o : int)\n    foo() <| $(b : int)\n        ¦', ['b', 'o']],
	['multiline initializer', 'def a(x : int)\n    let y = foo(1,\n        2)\n    ¦', ['x', 'y']],
	['method', 'class C\n    f : int\n    def m(x : int)\n        ¦', ['self', 'x'], 'C'],
	['after a global let block', 'let\n    A = 1\n    B = 2\ndef a()\n    ¦', ['A', 'B']],
])

test('`options gen2` in the file is stronger than the settings', () => {
	assert.deepEqual(scopeAt('options gen2\ndef a(x : int) {\nlet y = 1\n¦', false).variables.map(it => it.name).sort(), ['x', 'y'])
	assert.deepEqual(scopeAt('options gen2 = false\ndef a(x : int)\n    if x > 1\n        let y = 1\n    ¦', true).variables.map(it => it.name), ['x'])
})

test('module level variables are marked as global', () => {
	const scope = scopeAt('let G = 1\nlet {\n\tH = 1\n}\ndef a(x : int) {\n\tlet {\n\t\ty = 1\n\t}\n\t¦', true)
	const globals = scope.variables.filter(it => it.global).map(it => it.name).sort()
	assert.deepEqual(globals, ['G', 'H'])
})

test('declared types', () => {
	const scope = scopeAt('def a(x : int; y : array<int>) {\n\tlet z : float = 1.0\n\t¦', true)
	const types = Object.fromEntries(scope.variables.map(it => [it.name, it.type]))
	assert.deepEqual(types, { x: 'int', y: 'array<int>', z: 'float' })
})

test('unfinished code does not throw', () => {
	const code = 'options gen2\nclass C {\n\tdef m(x : int = 1) : int {\n\t\tlet l <- @ capture(= x) (b : int) { return [for (i in range(b)); "{i + x}"]; }\n\t\tlet {\n\t\t\tq = 1\n\t\t}\n\t}\n}\n'
	for (let i = 0; i <= code.length; i++) {
		findScope(code.substring(0, i), true)
		findScope(code.substring(0, i), false)
		findScope(code.substring(i), true)
		findScope(code.substring(i), false)
	}
})
