// The whole server with the real compiler: `daslang` from PATH or from the DASLANG variable.
const { test, describe, before, after } = require('node:test')
const assert = require('node:assert/strict')
const { LspClient, findCompiler, positionAt } = require('./lspClient')

const compiler = findCompiler()

const LIB = `options gen2
module lib public

struct LibStruct {
	lib_field : int
}

def public lib_function(lib_arg : int) : int {
	return lib_arg
}
`

// `¦` is the place where the code is typed
const MAIN = `options gen2
require lib

struct Foo {
	foo_field : int
}

class Bar {
	bar_field : int
	def bar_method(method_arg : int) {
		pass
		/*method*/
	}
}

let GLOBAL_VALUE = 1

def other_function(other_arg : int) : int {
	let other_local = other_arg
	return other_local
}

[export]
def main() {
	let foo_value = Foo(foo_field = 1)
	let inferred = other_function(foo_value.foo_field)
	for (i in range(3)) {
		let closed_local = i
		print("{closed_local}")
	}
	/*main*/
	print("{inferred} {lib_function(GLOBAL_VALUE)}")
}
`

describe('language server', { skip: compiler ? false : 'daslang is not found, set DASLANG' }, () => {
	let client
	let files = 0

	before(async () => {
		client = new LspClient(compiler)
		await client.start()
		client.writeFile('lib.das', LIB)
	})
	after(() => client?.stop())

	/** Opens the valid code, then types `typed` instead of the marker, the new code may be broken */
	async function complete(marker, typed) {
		const uri = client.open(`complete${++files}.das`, MAIN)
		// the answer comes after the first validation
		await client.request('textDocument/documentSymbol', { textDocument: { uri } })
		const start = MAIN.indexOf(marker)
		assert.ok(start >= 0)
		const text = MAIN.replace(marker, typed)
		client.change(uri, text, 2)
		const res = await client.request('textDocument/completion', { textDocument: { uri }, position: positionAt(text, start + typed.length) })
		// CompletionItem[] or CompletionList, both are valid
		const list = Array.isArray(res) ? { items: res, isIncomplete: false } : res
		return { items: new Map(list.items.map(it => [it.label, it])), isIncomplete: list.isIncomplete }
	}

	function checkItems(items, visible, hidden) {
		assert.deepEqual(visible.filter(it => !items.has(it)), [], 'missing items')
		assert.deepEqual(hidden.filter(it => items.has(it)), [], 'unexpected items')
	}

	test('test code is valid', async () => {
		const uri = client.open('valid.das', MAIN)
		await client.request('textDocument/documentSymbol', { textDocument: { uri } })
		assert.deepEqual(client.diagnostics.get(uri), [])
	})

	for (const version of [0, 1]) { // Neovim starts from 0, VS Code from 1
		test(`requests right after opening a file, version ${version}`, async () => {
			const uri = client.open(`open${version}.das`, MAIN, version)
			const call = MAIN.indexOf('other_function(foo_value')
			const [definition, hints] = await Promise.all([
				client.request('textDocument/definition', { textDocument: { uri }, position: positionAt(MAIN, call + 2) }),
				client.request('textDocument/inlayHint', { textDocument: { uri }, range: { start: positionAt(MAIN, 0), end: positionAt(MAIN, MAIN.length) } }),
			])
			const target = [definition].flat()[0]
			assert.equal(target?.uri, uri)
			assert.equal(target.range.start.line, positionAt(MAIN, MAIN.indexOf('def other_function')).line)
			assert.ok(hints?.length > 0, 'no inlay hints')
		})
	}

	test('expression: only visible variables', async () => {
		const { items } = await complete('/*main*/', 'let x = ')
		checkItems(items,
			['foo_value', 'inferred', 'GLOBAL_VALUE', 'other_function', 'lib_function', 'Foo', 'LibStruct', 'print'],
			['x', 'i', 'closed_local', 'other_arg', 'other_local', 'lib_arg', 'method_arg', 'foo_field', 'lib_field', 'bar_field', '+', '$'])
	})

	test('expression: names are valid identifiers', async () => {
		const { items } = await complete('/*main*/', 'let x = ')
		const functions = [...items.values()].filter(it => it.kind === 3).map(it => it.label)
		assert.ok(functions.length > 0)
		assert.deepEqual(functions.filter(it => !/^[A-Za-z_]\w*$/.test(it)), [])
	})

	test('expression: type of an inferred variable', async () => {
		const { items } = await complete('/*main*/', 'let x = ')
		assert.match(items.get('inferred').detail, /\bint\b/)
	})

	test('expression: ranking', async () => {
		const { items } = await complete('/*main*/', 'let x = ')
		const order = ['foo_value', 'other_function', 'lib_function', 'print', 'while']
		checkItems(items, order, [])
		const sorts = order.map(it => items.get(it).sortText)
		for (let i = 1; i < sorts.length; i++)
			assert.ok(sorts[i - 1] < sorts[i], `${order[i - 1]} (${sorts[i - 1]}) should be before ${order[i]} (${sorts[i]})`)
		assert.equal(items.get('GLOBAL_VALUE').sortText, items.get('other_function').sortText)
	})

	test('method: members of the class', async () => {
		const { items } = await complete('/*method*/', 'let x = ')
		checkItems(items, ['self', 'method_arg', 'bar_field', 'bar_method'], ['foo_field', 'foo_value', 'other_arg'])
	})

	test('fields are suggested after a dot only', async () => {
		const dot = await complete('/*main*/', 'foo_value.')
		checkItems(dot.items, ['foo_field'], ['inferred', 'GLOBAL_VALUE'])
		const name = await complete('/*main*/', 'foo_value')
		checkItems(name.items, ['foo_value'], ['foo_field'])
	})

	test('names with __ are suggested after typing __', async () => {
		const empty = await complete('/*main*/', 'let x = ')
		assert.deepEqual([...empty.items.keys()].filter(it => it.startsWith('__')), [])
		assert.equal(empty.isIncomplete, true) // the client has to ask again when __ is typed
		const word = await complete('/*main*/', 'let x = fo')
		assert.equal(word.isIncomplete, false)
		const typed = await complete('/*main*/', 'let x = __')
		// builtin functions, the compiler doesn't allow to declare such names
		assert.ok([...typed.items.keys()].some(it => it.startsWith('__')))
	})

	test('type position: only types', async () => {
		const { items } = await complete('/*main*/', 'var x : ')
		checkItems(items, ['Foo', 'Bar', 'LibStruct', 'int', 'array'], ['foo_value', 'other_function', 'print', 'while'])
	})
})
