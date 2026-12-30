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

export interface ScopeVariable {
	name: string
	line: number
	/** declared type, empty when it's inferred */
	type: string
	/** module level variable */
	global: boolean
}

export interface CodeScope {
	/** visible variables, inner ones hide outer ones with the same name */
	variables: ScopeVariable[]
	/** class or structure when the cursor is inside of its method */
	className: string
}

/** Vars of a header (`def`, `for`, `$()`, etc) which wait for the body */
interface PendingScope {
	vars: ScopeVariable[]
	isolated?: boolean
	structName?: string
	isStruct?: boolean
	methodOf?: string
	isLetBlock?: boolean
}

interface Frame extends PendingScope {
	bracket: string // '' for indented block, 'root' for the file
	indent: number // -1 - unknown yet
	exprVars: ScopeVariable[] // arguments of `$(a) => expr`, live until the end of the expression
	letVars: ScopeVariable[] // `let` which isn't finished yet, not visible in its own initializer
	forVars?: ScopeVariable[] // for (vars in ...)
}

const DECLARATION_MODIFIERS = new Set(['private', 'public', 'sealed', 'template', 'abstract', 'shared', 'static', 'override'])
const NOT_CONTINUED_AFTER = new Set([')', ']', '}', '{', ';', '?', '>', '#', '++', '--', '$', '@', '@@', '<|', '&'])
const NOT_CONTINUATION = new Set(['(', '[', '{', '}', '$', '@', '@@', '-', '!', '~', '*', '++', '--', '<|', '::', '"'])

/** Is the line which starts with `tok` a continuation of the previous line */
function isContinuedLine(prev: CodeToken, tok: CodeToken): boolean {
	if (prev?.kind === 'op' && !NOT_CONTINUED_AFTER.has(prev.text))
		return true
	return tok.kind === 'op' && tok.text !== '' && !NOT_CONTINUATION.has(tok.text)
}

function isGen2(tokens: CodeToken[], defaultGen2: boolean): boolean {
	let res = defaultGen2
	for (let i = 1; i < tokens.length; i++) {
		if (tokens[i].text === 'gen2' && tokens[i - 1].text === 'options')
			res = !(tokens[i + 1]?.text === '=' && tokens[i + 2]?.text === 'false')
	}
	return res
}

function closingBracket(tokens: CodeToken[], open: number): number {
	let depth = 0
	for (let i = open; i < tokens.length; i++) {
		if (tokens[i].kind !== 'op')
			continue
		if (OPEN_BRACKETS.includes(tokens[i].text))
			depth++
		else if (CLOSE_BRACKETS.includes(tokens[i].text) && --depth === 0)
			return i
	}
	return -1
}

/** Reads `a, b aka c, (d, e)`, returns index of the first token after names */
function readNames(tokens: CodeToken[], start: number, res: ScopeVariable[]): number {
	let i = start
	for (; i < tokens.length; i++) {
		const tok = tokens[i]
		if (tok.text === '@' && tokens[i + 1]?.kind === 'id') // annotation
			i++
		else if (tok.kind === 'id') {
			if (tok.text === 'in')
				break
			if (!['var', 'let', 'inscope', 'aka', 'const'].includes(tok.text))
				res.push({ name: tok.text, line: tok.line, type: '', global: false })
		}
		else if (tok.text !== ',' && tok.text !== '(' && tok.text !== ')')
			break
	}
	return i
}

function readType(tokens: CodeToken[], start: number, stop: (tok: CodeToken) => boolean): { type: string, end: number } {
	let type = ''
	let depth = 0
	let prev: CodeToken = null
	let i = start
	for (; i < tokens.length; i++) {
		const tok = tokens[i]
		if (depth === 0 && stop(tok))
			break
		if (['<', '(', '['].includes(tok.text))
			depth++
		else if (['>', ')', ']'].includes(tok.text) && --depth < 0)
			break
		if (prev && (prev.kind === 'id' && tok.kind === 'id' || prev.text === ';' || prev.text === ',' || prev.text === ':' || tok.text === ':'))
			type += ' '
		type += tok.text
		prev = tok
	}
	return { type, end: i }
}

const INIT_OPS = ['=', '<-', ':=']

/** Reads arguments between brackets: `a, b : int; var c : float = 1.0` */
function readArguments(tokens: CodeToken[], open: number, close: number): ScopeVariable[] {
	const res: ScopeVariable[] = []
	const args = tokens.slice(open + 1, close)
	let i = 0
	while (i < args.length) {
		const names: ScopeVariable[] = []
		i = readNames(args, i, names)
		if (args[i]?.text === ':') {
			const { type, end } = readType(args, i + 1, tok => tok.text === ';' || tok.text === ',' || INIT_OPS.includes(tok.text))
			names.forEach(it => it.type = type)
			i = end
		}
		res.push(...names)
		// default value
		let depth = 0
		for (; i < args.length; i++) {
			const text = args[i].text
			if (OPEN_BRACKETS.includes(text))
				depth++
			else if (CLOSE_BRACKETS.includes(text))
				depth--
			else if (depth === 0 && (text === ';' || text === ','))
				break
		}
		i++
	}
	return res
}

/**
 * Finds variables visible at the end of `textBefore`.
 * Blocks are detected by brackets (gen2) or by brackets and indentation (gen1).
 */
export function findScope(textBefore: string, defaultGen2: boolean): CodeScope {
	const code = textBefore.replace(/[\w`]+$/, '')
	const { tokens } = tokenize(code)
	const gen2 = isGen2(tokens, defaultGen2)
	// the cursor itself, it closes finished blocks in gen1
	const lastLine = code.substring(code.lastIndexOf('\n') + 1)
	tokens.push({ text: '', kind: 'op', line: 0, indent: lastLine.length, first: lastLine.trim().length === 0 })

	const newFrame = (bracket: string, indent: number, scope?: PendingScope): Frame =>
		({ vars: [], ...scope, bracket, indent, exprVars: [], letVars: [] })
	const frames: Frame[] = [newFrame('root', 0)]
	let pending: PendingScope = null
	const top = () => frames[frames.length - 1]

	function endStatement() {
		const frame = top()
		frame.vars.push(...frame.letVars)
		frame.letVars = []
		frame.exprVars = []
	}

	/** Removes frames[idx] and all frames inside of it */
	function popFrames(idx: number) {
		const frame = frames[idx]
		frames.length = idx
		// `let` block isn't a scope, its variables are visible after it
		if (frame.isLetBlock) {
			const vars = [...frame.vars, ...frame.letVars]
			vars.forEach(it => it.global = idx === 1)
			top().vars.push(...vars)
		}
	}

	function closeFrame(brackets: string[]) {
		for (let i = frames.length - 1; i > 0; i--) {
			if (brackets.includes(frames[i].bracket)) {
				popFrames(i)
				return
			}
			if (frames[i].bracket !== '')
				return // broken code, ignore the bracket
		}
	}

	/** returns index of the last consumed token */
	function readLet(start: number): number {
		const names: ScopeVariable[] = []
		let i = readNames(tokens, start, names)
		if (tokens[i]?.text === ':') {
			const { type, end } = readType(tokens, i + 1, tok => tok.first || tok.text === ';' || tok.text === ',' || tok.text === '' || INIT_OPS.includes(tok.text))
			names.forEach(it => it.type = type)
			i = end
		}
		const frame = top()
		names.forEach(it => it.global = frames.length === 1)
		frame.letVars.push(...names)
		return i - 1
	}

	for (let i = 0; i < tokens.length; i++) {
		const tok = tokens[i]
		const next = tokens[i + 1]
		const inStatements = ['', 'root', '{'].includes(top().bracket)

		if (tok.first && inStatements && !isContinuedLine(tokens[i - 1], tok)) {
			if (gen2 || tok.text === '}') {
				endStatement()
				if (tok.text !== '{')
					pending = null
			}
			else {
				while (top().bracket === '' && tok.indent < top().indent) {
					endStatement()
					popFrames(frames.length - 1)
				}
				if (top().indent < 0)
					top().indent = tok.indent
				if (tok.indent > top().indent) {
					// unfinished `let` stays in the outer frame
					frames.push(newFrame('', tok.indent, pending))
					pending = null
				}
				else {
					endStatement()
					if (tok.text !== '{')
						pending = null
				}
			}
			if (top().isLetBlock && (tok.kind === 'id' || tok.text === '(' || tok.text === '@')) {
				i = readLet(i)
				continue
			}
		}

		if (tok.kind === 'op') {
			switch (tok.text) {
				case '{':
					frames.push(newFrame('{', -1, pending))
					pending = null
					if (top().isLetBlock && next.kind === 'id' && !next.first)
						i = readLet(i + 1)
					break
				case INTERPOLATION:
				case '(':
				case '[':
					frames.push(newFrame(tok.text, -1))
					break
				case '}':
					closeFrame(['{', INTERPOLATION])
					break
				case ']':
					closeFrame(['['])
					break
				case ')': {
					const vars = top().forVars
					closeFrame(['('])
					if (!vars)
						break
					if (next.text === '{' || next.first)
						pending = { vars }
					else if (next.text === ';' || next.text === ',') // comprehension
						top().vars.push(...vars)
					else
						top().exprVars.push(...vars)
					break
				}
				case ';':
					if (inStatements) {
						endStatement()
						if (top().isLetBlock && !next.first && next.kind === 'id')
							i = readLet(i + 1)
					}
					else
						top().exprVars = []
					break
				case ',':
					top().exprVars = []
					// let a = 1, b = 2
					if (top().letVars.length > 0 && next.kind === 'id' && [':', ',', ...INIT_OPS].includes(tokens[i + 2]?.text)) {
						endStatement()
						i = readLet(i + 1)
					}
					break
				case '=>':
					if (pending) {
						if (pending.isolated)
							frames.push(newFrame('', tok.indent, pending))
						else
							top().exprVars.push(...pending.vars)
						pending = null
					}
					break
				case '$':
				case '@':
				case '@@': {
					let open = i + 1
					if (tokens[open].text === '[' || (tokens[open].text === 'capture' && tokens[open + 1]?.text === '(')) {
						const close = closingBracket(tokens, tokens[open].text === '[' ? open : open + 1)
						if (close < 0)
							break
						open = close + 1
					}
					// functions don't capture variables
					pending = { vars: [], isolated: tok.text === '@@' }
					if (tokens[open]?.text === '(') {
						const close = closingBracket(tokens, open)
						if (close < 0) {
							pending = null
							break
						}
						pending.vars = readArguments(tokens, open, close)
						i = close
					}
					else if (tokens[open]?.kind === 'id' || tok.text === '@@')
						pending = null
					break
				}
			}
			continue
		}
		if (tok.kind !== 'id' || ['.', '?.', '->', '::'].includes(tokens[i - 1]?.text))
			continue

		switch (tok.text) {
			case 'def': {
				let open = i + 1
				while (tokens[open].text !== '(' && tokens[open].text !== '' && !tokens[open].first && !['{', '=>', ':'].includes(tokens[open].text))
					open++
				if (tokens[open].text === '(' && tokens[open - 1].text === 'operator') // def operator ()(args)
					open += 2
				const owner = frames.slice().reverse().find(it => it.isStruct)
				pending = { vars: [], isolated: true, methodOf: owner?.structName }
				if (owner)
					pending.vars.push({ name: 'self', line: tok.line, type: owner.structName, global: false })
				if (tokens[open]?.text === '(') {
					const close = closingBracket(tokens, open)
					if (close < 0) {
						i = open - 1
						pending = null
						break
					}
					pending.vars.push(...readArguments(tokens, open, close))
					i = close
				}
				else
					i = open - 1
				break
			}
			case 'struct':
			case 'class':
			case 'enum':
			case 'bitfield':
			case 'variant':
			case 'tuple': {
				let name = i + 1
				while (DECLARATION_MODIFIERS.has(tokens[name]?.text))
					name++
				if (tokens[name]?.kind === 'id' && (i === 0 || tok.first || tokens[i - 1].text === ']' || tokens[i - 1].text === ';'))
					pending = { vars: [], isStruct: true, structName: tokens[name].text }
				break
			}
			case 'let':
			case 'var':
			case 'assume':
				if (top().isStruct || !inStatements)
					break
				if (next.text === '{' || (next.first && next.indent > tok.indent && next.text !== ''))
					pending = { vars: [], isLetBlock: true }
				else
					i = readLet(i + 1)
				break
			case 'for': {
				const vars: ScopeVariable[] = []
				const end = readNames(tokens, i + 1, vars)
				if (tokens[end]?.text !== 'in')
					break
				if (next.text === '(') {
					frames.push(newFrame('(', -1))
					top().forVars = vars
				}
				else if (tokens[i - 1] && ['[', '{'].includes(tokens[i - 1].text) && !tok.first)
					top().vars.push(...vars) // gen1 comprehension
				else
					pending = { vars }
				i = end
				break
			}
		}
	}

	const visible = new Map<string, ScopeVariable>()
	let className = ''
	let hidden = false
	for (let i = frames.length - 1; i >= 0; i--) {
		const frame = frames[i]
		if (hidden && i > 0)
			continue
		for (const vars of [frame.exprVars, frame.vars]) {
			for (let j = vars.length - 1; j >= 0; j--) {
				if (vars[j].name !== '_' && !visible.has(vars[j].name))
					visible.set(vars[j].name, vars[j])
			}
		}
		className = className || frame.methodOf || ''
		hidden = hidden || !!frame.isolated
	}
	return { variables: [...visible.values()], className }
}
