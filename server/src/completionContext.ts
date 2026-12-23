// Text based analysis of the code before the cursor.
// Compiler tokens describe the last version of the file that compiled, while completion is
// requested in the middle of typing, so the position kind is detected from the actual text.

export interface CodeToken {
	text: string
	kind: 'id' | 'number' | 'string' | 'op'
	line: number
	indent: number // column of the first token in the line
	first: boolean // first token in the line
}

/** Opens an interpolated expression inside a string: "{ */
const INTERPOLATION = '"{'

const MULTI_CHAR_OPS = ['<<=', '>>=', '&&=', '||=', '^^=', '::', '->', '<-', '<|', '|>', '=>', '@@', ':=', '<=', '==', '!=', '?.', '??', '&&', '||', '^^',
	'+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '++', '--']

const ID_START = /[A-Za-z_`]/
const ID_PART = /[\w`]/

/** Splits code to tokens. When the code ends inside of a string or a comment `inText` is true. */
export function tokenize(code: string): { tokens: CodeToken[], inText: boolean } {
	const tokens: CodeToken[] = []
	let pos = 0
	let line = 0
	let lineStart = 0
	let indent = 0
	let first = true

	function push(text: string, kind: CodeToken['kind']) {
		if (first)
			indent = pos - lineStart
		tokens.push({ text, kind, line, indent, first })
		first = false
		pos += text.length
	}

	function newLine() {
		line++
		lineStart = pos + 1
		first = true
	}

	// returns true if the end of code is reached inside of the string itself
	function readString(): boolean {
		push('"', 'string')
		while (pos < code.length) {
			const ch = code[pos]
			if (ch === '\\') {
				pos += 2
				continue
			}
			if (ch === '\n') {
				const wasFirst = first
				newLine()
				first = wasFirst
			}
			if (ch === '"') {
				pos++
				return false
			}
			if (ch === '{') {
				const start = tokens.length
				tokens.push({ text: INTERPOLATION, kind: 'op', line, indent, first: false })
				pos++
				if (readCode(true))
					return true
				if (pos >= code.length)
					return false
				// the interpolation is closed, it can't affect the code after it
				tokens.length = start
			}
			pos++
		}
		return true
	}

	function readCode(interpolation: boolean): boolean {
		let depth = 0
		while (pos < code.length) {
			const ch = code[pos]
			if (ch === '\n') {
				newLine()
				pos++
			}
			else if (ch === ' ' || ch === '\t' || ch === '\r')
				pos++
			else if (code.startsWith('//', pos)) {
				const end = code.indexOf('\n', pos)
				if (end < 0)
					return true
				pos = end
			}
			else if (code.startsWith('/*', pos)) {
				let commentDepth = 0
				do {
					if (pos >= code.length)
						return true
					if (code.startsWith('/*', pos)) {
						commentDepth++
						pos += 2
					}
					else if (code.startsWith('*/', pos)) {
						commentDepth--
						pos += 2
					}
					else {
						if (code[pos] === '\n')
							newLine()
						pos++
					}
				} while (commentDepth > 0)
			}
			else if (ch === '"') {
				if (readString())
					return true
			}
			else if (ch === '\'' && /^'(\\.[^']*|[^'\\])'/.test(code.substring(pos, pos + 12)))
				push(/^'(\\.[^']*|[^'\\])'/.exec(code.substring(pos, pos + 12))[0], 'number')
			else if (ID_START.test(ch)) {
				let end = pos + 1
				while (end < code.length && ID_PART.test(code[end]))
					end++
				push(code.substring(pos, end), 'id')
			}
			else if (ch >= '0' && ch <= '9')
				push(/^\d(\w|\.(?=\d))*/.exec(code.substring(pos, pos + 64))[0], 'number')
			else {
				if (interpolation) {
					if (ch === '{')
						depth++
					else if (ch === '}' && depth-- === 0)
						return false
				}
				push(MULTI_CHAR_OPS.find(op => code.startsWith(op, pos)) ?? ch, 'op')
			}
		}
		return false
	}

	const inText = readCode(false)
	return { tokens, inText }
}

const OPEN_BRACKETS = ['(', '[', '{', INTERPOLATION]
const CLOSE_BRACKETS = [')', ']', '}']

/** Index of the bracket which is closed by tokens[close], -1 if there is no such bracket */
function matchingBracket(tokens: CodeToken[], close: number): number {
	let depth = 0
	for (let i = close; i >= 0; i--) {
		if (CLOSE_BRACKETS.includes(tokens[i].text))
			depth++
		else if (OPEN_BRACKETS.includes(tokens[i].text) && --depth === 0)
			return i
	}
	return -1
}

/** Index of the nearest bracket which is still open before tokens[idx], -1 for the top level */
function enclosingBracket(tokens: CodeToken[], idx: number): number {
	for (let i = idx - 1; i >= 0; i--) {
		if (CLOSE_BRACKETS.includes(tokens[i].text))
			i = Math.max(0, matchingBracket(tokens, i))
		else if (OPEN_BRACKETS.includes(tokens[i].text))
			return i
	}
	return -1
}

/** Names which are followed by types in angle brackets */
const GENERIC_TYPES = new Set(['array', 'table', 'iterator', 'smart_ptr', 'fixed_array', 'tuple', 'variant', 'block', 'function', 'lambda', 'generator',
	'type', 'cast', 'upcast', 'reinterpret', 'default'])

function isTypeAngle(tokens: CodeToken[], idx: number): boolean {
	return idx > 0 && tokens[idx].text === '<' && GENERIC_TYPES.has(tokens[idx - 1].text)
}

const TYPE_OPS = new Set(['::', ',', ';', '?', '#', '&', '|', '-', ':', '==', '$', '->', '@@'])

/** Is there an open `array<`, `tuple<`, etc before tokens[idx] */
function isInsideTypeAngle(tokens: CodeToken[], idx: number): boolean {
	let depth = 0
	for (let i = idx - 1; i >= 0; i--) {
		const tok = tokens[i]
		if (tok.text === '>')
			depth++
		else if (tok.text === '<') {
			if (depth-- === 0)
				return isTypeAngle(tokens, i)
		}
		else if (tok.text === ')' || tok.text === ']')
			i = Math.max(0, matchingBracket(tokens, i))
		else if (tok.kind === 'op' && !TYPE_OPS.has(tok.text) || tok.kind === 'string')
			return false
	}
	return false
}

/** Is it the bracket with arguments declaration: `def foo(`, `$(`, `@(`, `@@(`, `block<(` */
export function isArgumentsBracket(tokens: CodeToken[], open: number): boolean {
	if (open <= 0 || tokens[open].text !== '(')
		return false
	let prev = open - 1
	if (tokens[prev].text === ']') // $ [annotation] (args)
		prev = matchingBracket(tokens, prev) - 1
	if (prev < 0)
		return false
	const text = tokens[prev].text
	if (text === '$' || text === '@' || text === '@@')
		return true
	if (text === '<')
		return isTypeAngle(tokens, prev)
	if (text === ')') {
		// @ capture(= foo) (args)
		const captureOpen = matchingBracket(tokens, prev)
		return captureOpen > 0 && tokens[captureOpen - 1].text === 'capture'
	}
	// [def] private operator [] (args)
	for (let i = prev; i >= 0 && i > prev - 10; i--) {
		const tok = tokens[i]
		if (tok.text === 'def')
			return true
		if (tok.first || ['{', '}', ';', '=', ',', '=>'].includes(tok.text))
			return false
	}
	return false
}

const NOT_DECLARATION = new Set(['if', 'elif', 'else', 'static_if', 'static_elif', 'while', 'return', 'yield', 'default', 'case', 'for', 'in', 'is', 'as', 'not',
	'goto', 'label', 'with', 'assume', 'new', 'delete'])

/** Is tokens[colon] followed by a type. False for `a ? b : c`, string formats, etc */
function isTypeColon(tokens: CodeToken[], colon: number): boolean {
	let i = colon - 1
	if (i >= 0 && tokens[i].text === 'const') // def method() const : int
		i--
	if (i < 0)
		return false
	if (tokens[i].text === ')') {
		const open = matchingBracket(tokens, i)
		// function result or `let (a, b) : tuple<int; int>`
		return isArgumentsBracket(tokens, open) || (open > 0 && ['let', 'var', 'inscope'].includes(tokens[open - 1].text))
	}
	if (tokens[i].kind !== 'id')
		return false

	let hasComma = false
	for (; i >= 0; i--) {
		const tok = tokens[i]
		if (tok.kind === 'id') {
			if (['let', 'var', 'inscope', 'def', 'struct', 'class', 'enum', 'bitfield'].includes(tok.text))
				return true
			if (NOT_DECLARATION.has(tok.text))
				return false
			if (!tok.first)
				continue
			// first name in the line
			if (i > 0 && ['?', ':'].includes(tokens[i - 1].text))
				return false
		}
		else if (tok.text === ',') {
			hasComma = true
			continue
		}
		else if (tok.text === '@') { // field annotation
			if (!tok.first)
				continue
		}
		else if (tok.text === ':' && hasComma)
			return isTypeColon(tokens, i) // foo : int, bar : |
		else if (tok.text === '<')
			return isTypeAngle(tokens, i)
		else if (tok.text === '{')
			return true
		else if (tok.text !== ';' && tok.text !== '(' && !hasComma)
			return false

		const open = enclosingBracket(tokens, colon)
		if (open >= 0 && tokens[open].text === '(')
			return isArgumentsBracket(tokens, open)
		if (isInsideTypeAngle(tokens, colon))
			return true
		if (open >= 0 && tokens[open].text !== '{')
			return false
		if (!hasComma)
			return true
		// let foo = 1, bar : |
		for (let j = i; j > open; j--) {
			if (tokens[j].text === 'let' || tokens[j].text === 'var')
				return true
			if (tokens[j].text === ';')
				return false
		}
		return false
	}
	return true
}

/** Index of the first token of the type which ends before tokens[end] */
function skipTypeBack(tokens: CodeToken[], end: number): number {
	let i = end - 1
	while (i >= 0 && (['?', '#', '&', '-'].includes(tokens[i].text) || tokens[i].text === 'const' || tokens[i].text === ']'))
		i = tokens[i].text === ']' ? matchingBracket(tokens, i) - 1 : i - 1
	if (i >= 0 && tokens[i].text === '>') {
		let depth = 0
		for (; i >= 0; i--) {
			if (tokens[i].text === '>')
				depth++
			else if (tokens[i].text === '<' && --depth === 0)
				break
		}
		i--
	}
	if (i < 0 || tokens[i].kind !== 'id')
		return end
	return i > 1 && tokens[i - 1].text === '::' && tokens[i - 2].kind === 'id' ? i - 2 : i
}

/** Is a type expected right after the first `end` tokens */
function isTypeExpected(tokens: CodeToken[], end: number): boolean {
	if (end <= 0)
		return false
	const last = tokens[end - 1]
	switch (last.text) {
		case ':':
			return isTypeColon(tokens, end - 1)
		case '->': { // def foo() -> int
			const open = end > 1 && tokens[end - 2].text === ')' ? matchingBracket(tokens, end - 2) : -1
			return open > 0 && isArgumentsBracket(tokens, open)
		}
		case '<':
			return isTypeAngle(tokens, end - 1)
		case ',':
		case ';':
			return isInsideTypeAngle(tokens, end - 1)
		case '|': { // int | float
			const start = skipTypeBack(tokens, end - 1)
			return start < end - 1 && isTypeExpected(tokens, start)
		}
		case '=':
			for (let i = end - 2; i >= 0 && tokens[i].kind === 'id'; i--) {
				if (tokens[i].text === 'typedef')
					return true
			}
			return false
		case 'new':
			return true
		case 'const':
		case 'implicit':
		case 'explicit':
			return isTypeExpected(tokens, end - 1)
	}
	return false
}

export interface TypePosition {
	/** module name for `mod::|`, empty when there is no module prefix */
	mod: string
}

/** Returns null if the position isn't a type. `textBefore` is the document text up to the cursor. */
export function findTypePosition(textBefore: string): TypePosition | null {
	const { tokens, inText } = tokenize(textBefore.replace(/[\w`]+$/, ''))
	if (inText)
		return null
	let end = tokens.length
	let mod = ''
	if (end > 0 && tokens[end - 1].text === '::') {
		end--
		if (end > 0 && tokens[end - 1].kind === 'id') {
			end--
			// _:: and __:: aren't modules, they change the lookup rules only
			if (!/^_+$/.test(tokens[end].text))
				mod = tokens[end].text
		}
	}
	return isTypeExpected(tokens, end) ? { mod } : null
}
