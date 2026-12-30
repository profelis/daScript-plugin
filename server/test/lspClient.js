// Minimal LSP client which talks to the compiled server over stdio, like Neovim does.
const { spawn, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const SERVER = path.join(__dirname, '..', 'out', 'server.js')
const REQUEST_TIMEOUT = 30000

/** `DASLANG` or `daslang` from PATH, null when it isn't installed */
function findCompiler() {
	const compiler = process.env.DASLANG || 'daslang'
	const res = spawnSync(compiler, ['--version'], { stdio: 'ignore' })
	if (!res.error)
		return compiler
	if (process.env.DASLANG)
		throw new Error(`DASLANG=${compiler} can't be started: ${res.error.message}`)
	return null
}

class LspClient {
	constructor(compiler, settings = {}) {
		this.settings = { ...settings, compiler }
		this.dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'das-lsp-test-')))
		this.pending = new Map()
		/** uri -> messages */
		this.diagnostics = new Map()
		this.lastId = 0
		this.buffer = Buffer.alloc(0)
		this.process = spawn(process.execPath, [SERVER, '--stdio'], { stdio: ['pipe', 'pipe', 'ignore'] })
		this.process.stdout.on('data', data => this.onData(data))
	}

	async start() {
		const uri = pathToFileURL(this.dir).href
		await this.request('initialize', {
			processId: process.pid,
			rootUri: uri,
			workspaceFolders: [{ uri, name: 'test' }],
			capabilities: { workspace: { configuration: true, workspaceFolders: true, inlayHint: { refreshSupport: true } }, textDocument: {} },
		})
		this.notify('initialized', {})
	}

	async stop() {
		const exited = new Promise(resolve => this.process.once('exit', resolve))
		this.process.kill()
		await exited
		fs.rmSync(this.dir, { recursive: true, force: true })
	}

	onData(data) {
		this.buffer = Buffer.concat([this.buffer, data])
		for (;;) {
			const header = this.buffer.indexOf('\r\n\r\n')
			if (header < 0)
				return
			const start = header + 4
			const length = Number(/Content-Length: (\d+)/i.exec(this.buffer.toString('utf8', 0, header))[1])
			if (this.buffer.length < start + length)
				return
			const message = JSON.parse(this.buffer.toString('utf8', start, start + length))
			this.buffer = this.buffer.subarray(start + length)
			this.onMessage(message)
		}
	}

	onMessage(message) {
		if (message.method) {
			if (message.method === 'textDocument/publishDiagnostics')
				this.diagnostics.set(message.params.uri, message.params.diagnostics.map(it => it.message))
			if (message.id !== undefined) // request from the server
				this.send({ id: message.id, result: message.method === 'workspace/configuration' ? message.params.items.map(() => this.settings) : null })
			return
		}
		const request = this.pending.get(message.id)
		if (!request)
			return
		this.pending.delete(message.id)
		clearTimeout(request.timer)
		if (message.error)
			request.reject(new Error(message.error.message))
		else
			request.resolve(message.result)
	}

	send(message) {
		const body = JSON.stringify({ jsonrpc: '2.0', ...message })
		this.process.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
	}

	notify(method, params) {
		this.send({ method, params })
	}

	request(method, params) {
		const id = ++this.lastId
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id)
				reject(new Error(`${method} timed out`))
			}, REQUEST_TIMEOUT)
			this.pending.set(id, { resolve, reject, timer })
			this.send({ id, method, params })
		})
	}

	writeFile(name, text) {
		const file = path.join(this.dir, name)
		fs.writeFileSync(file, text)
		return pathToFileURL(file).href
	}

	open(name, text, version = 1) {
		const uri = this.writeFile(name, text)
		this.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'dascript', version, text } })
		return uri
	}

	change(uri, text, version) {
		this.notify('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] })
	}
}

/** Position of `offset` in the text */
function positionAt(text, offset) {
	const lines = text.substring(0, offset).split('\n')
	return { line: lines.length - 1, character: lines[lines.length - 1].length }
}

module.exports = { LspClient, findCompiler, positionAt }
