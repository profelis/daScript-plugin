# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

VS Code extension and language server for daScript (daslang). The server also works without VS Code, see Neovim in `README.md`.

## Commands

- `npm install` - install dependencies of the root, client and server packages
- `npm run compile` - compile client and server to `client/out` and `server/out`
- `npm run watch` - recompile on changes
- `npm run lint` - ESLint for client and server sources
- `npm test` - compile and run all tests
- `node --test server/test/scope.test.js` - run one test file, needs compiled `server/out`
- `node --test --test-name-pattern="ranking" server/test/server.test.js` - run tests by name

To try the extension use the `Launch Client` debug configuration, it attaches to the server too.

## Architecture

### Client (`client/src`)

`extension.ts` starts one language server for each outermost workspace folder and registers the debug adapter (launch and attach). Workspace commands in `commands.ts` are not registered now: registration breaks on the second client.

### Server (`server/src`)

- `server.ts` - LSP handlers, running the compiler, processing of its results (`storeValidationResult`)
- `completion.ts` - data structures of the compiler output, type lookup, descriptions, sort order of completion items
- `completionContext.ts` - text analysis before the cursor: `findTypePosition` (is a type expected here) and `findScope` (visible variables), for gen1 and gen2 syntax
- `validatingQueue.ts` - queue of compiler processes, one task for each file
- `dasSettings.ts` - settings and their defaults

### Validation

1. A document change puts it in the queue. A task with the same version is shared, a task with another version is cancelled.
2. The server runs `validate_file.das` with the daslang compiler. The text goes through a temporary file, the result comes back as JSON.
3. `storeValidationResult` publishes diagnostics and stores data for all other requests in `validatingResults`. A result for an outdated document version is ignored.

`server/0.6.0`, `server/0.6.1` and `server/0.6.3` hold `validate_file.das` for different compiler versions. The directory is selected by `daslang --version`, see `VERSION_SCRIPT_DIRS`. Each directory is used for its version and newer ones, so a fix may be needed in several of them.

### Things to remember

- Compiler data describes the last version that compiled. While typing the code is usually broken, so the context at the cursor must come from the text, not from compiler tokens.
- Clients other than VS Code send only the settings that the user wrote. Keep `defaultSettings` in `dasSettings.ts` in sync with `contributes.configuration` in `package.json`.
- Document versions start from 0 in Neovim and from 1 in VS Code.
- Global completion items are shared between files, copy them before changing.

## Tests

Tests are in `server/test` and use the Node.js test runner without extra dependencies.

- `scope.test.js` - `findScope`, doesn't need the compiler. `¦` in the code is the cursor.
- `server.test.js` - the whole server over stdio with the real compiler, `lspClient.js` is the client. The compiler is `daslang` from `PATH` or from the `DASLANG` variable. Without it these tests are skipped, a wrong `DASLANG` is an error.

Add a test for each fixed bug.

GitHub workflows:

- `tests.yml` - lint and tests on pull requests and pushes to `v2`, with a released daslang. Update its version and checksum together.
- `nightly-compile.yml` - compiles the newest `server/<version>` scripts and runs tests with daslang from master

## Conventions

- Tabs and no semicolons in TypeScript
- The main development branch is `v2`, history is linear: pull requests are merged with rebase
- The version is changed in both `package.json` and `package-lock.json`
