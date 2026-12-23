# daScript language plugin

Plugin for scripting language [daScript](https://dascript.org/)

## Installation

- Install extension directly from [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=profelis.dascript-plugin)
- Download daScript from github repository [GaijinEntertainment/daScript](https://github.com/GaijinEntertainment/daScript)
- Set path to compiler in daScript settings section

> Note for VSCodium users: you might need to install the plugin's dependencies manually when installing it from VSIX (e.g. [dascript](https://marketplace.visualstudio.com/items?itemName=eguskov.dascript) extension).

## Features

- Debugger
- Code diagnostics
- Code completion
- Hover hints
- Go to definition
- Go to type definition
- Snippets
- Semantic highlighting
- Inlay hints (type name hint, parameter name hint, return type hint)

## Neovim

The language server works without VS Code. It needs Node.js and Neovim 0.11 or newer.

Build the server:

```sh
git clone https://github.com/profelis/daScript-plugin.git
cd daScript-plugin
npm install
npm run compile
```

Add to `init.lua`, with your own paths:

```lua
vim.filetype.add({ extension = { das = 'dascript' } })

vim.lsp.config('dascript', {
  cmd = { 'node', '/path/to/daScript-plugin/server/out/server.js', '--stdio' },
  filetypes = { 'dascript' },
  root_markers = { '.git' },
  settings = {
    dascript = {
      compiler = '/path/to/daslang',
    },
  },
})
vim.lsp.enable('dascript')
```

`compiler` is `daslang` from `PATH` by default. Other settings are optional and have the same names and defaults as in VS Code, for example `dascript.project.file` is `project = { file = '...' }`.

Completion is available with `<C-x><C-o>`. To open it automatically after `.`:

```lua
vim.api.nvim_create_autocmd('LspAttach', {
  callback = function(ev)
    local client = vim.lsp.get_client_by_id(ev.data.client_id)
    if client and client.name == 'dascript' then
      vim.lsp.completion.enable(true, client.id, ev.buf, { autotrigger = true })
    end
  end,
})
```

If something goes wrong, check `:checkhealth vim.lsp` and the log file from `:lua print(vim.lsp.log.get_filename())`.

## Development

- run `npm install` in this folder. This installs all necessary npm modules in both the client and server folder
- open VS Code on this folder.
- Press Ctrl+Shift+B to compile the client and server
- Switch to the Debug viewlet
- Select `Launch Client` from the drop down
- Run the lauch config
- If you want to debug the server as well use the launch configuration `Attach to Server`

## Issues
Run into a bug? Report it [here](https://github.com/profelis/daScript-plugin/issues).
