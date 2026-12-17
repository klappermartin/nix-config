-- nvim --headless -u NONE -l tests/nvim-effect-tsgo.lua [nvim-lspconfig checkout]
local lspconfig = arg[1] or vim.fn.stdpath("data") .. "/lazy/nvim-lspconfig"
vim.opt.runtimepath:prepend(lspconfig)
local opts = {}
for _, spec in ipairs(dofile("darwin/home/programs/nvim/lua/plugins/languages.lua")) do
  if spec[1] == "neovim/nvim-lspconfig" then
    spec.opts.setup.tsc(nil, opts)
  end
end
local root = vim.fn.tempname()
vim.fn.mkdir(root, "p")
root = assert(vim.uv.fs_realpath(root))
local bin = root .. "/node_modules/.bin"
vim.fn.mkdir(bin, "p")
local function binary(name, directory, version)
  local path = (directory or bin) .. "/" .. name
  vim.fn.writefile({ "#!/bin/sh", "echo 'Version " .. (version or "7.0.0") .. "'" }, path)
  assert(vim.fn.setfperm(path, "rwx------") == 1)
  return path
end
local function workspace(file)
  local result
  vim.fn.writefile({}, root .. "/" .. file)
  opts.root_dir(vim.fn.bufadd(root .. "/" .. file), function(dir) result = dir end)
  return result
end
local ok, err = xpcall(function()
  vim.env.PATH = root -- no system TypeScript or Effect binary
  vim.fn.writefile({}, root .. "/package-lock.json")
  local effect = binary("effect-tsgo")
  assert(workspace("main.ts") == root, "Effect-only workspace did not attach")
  local argv
  local start = vim.lsp.rpc.start
  vim.lsp.rpc.start = function(cmd)
    argv = cmd
    return {}
  end
  opts.cmd({}, { root_dir = root })
  assert(vim.deep_equal(argv, { effect, "tsc", "--lsp", "--stdio" }))
  vim.fn.mkdir(root .. "/nested")
  vim.fn.mkdir(root .. "/nested/ts/sub", "p")
  assert(vim.uv.fs_symlink(root .. "/node_modules", root .. "/nested/ts/node_modules"))
  vim.fn.writefile({}, root .. "/nested/deno.json")
  vim.fn.writefile({}, root .. "/nested/ts/package-lock.json")
  vim.fn.writefile({}, root .. "/nested/ts/sub/deno.jsonc")
  assert(workspace("nested/ts/main.ts") == root .. "/nested/ts", "outer Deno config masked TS workspace")
  assert(workspace("nested/ts/sub/main.ts") == nil, "outer deno.json masked nearer deno.jsonc")
  vim.fn.delete(root .. "/nested/deno.json")
  vim.fn.writefile({}, root .. "/nested/deno.lock")
  assert(workspace("nested/mod.ts") == nil, "nested Deno lock ignored")
  vim.fn.writefile({}, root .. "/deno.jsonc")
  assert(workspace("main.ts") == nil, "Deno config at project root ignored")
  vim.fn.delete(root .. "/deno.jsonc")
  vim.fn.delete(effect)
  local tsc = binary("tsc")
  assert(workspace("main.ts") == root)
  opts.cmd({}, { root_dir = root })
  assert(vim.deep_equal(argv, { tsc, "--lsp", "--stdio" }), "stock tsc fallback changed")
  vim.fn.writefile({ "#!" .. root .. "/missing-interpreter" }, effect)
  assert(vim.fn.setfperm(effect, "rwx------") == 1)
  vim.lsp.rpc.start = function(cmd, ...)
    if cmd[1] == effect then
      return start(cmd, ...)
    end
    argv = cmd
    return {}
  end
  argv = nil
  opts.cmd({}, { root_dir = root })
  assert(argv[1] == tsc, "unlaunchable Effect shim blocked the project compiler")
  vim.fn.delete(effect)
  vim.env.XDG_DATA_HOME = root .. "/data"
  local mason = vim.fn.stdpath("data") .. "/mason/bin"
  assert(vim.startswith(mason, root .. "/"))
  vim.fn.mkdir(mason, "p")
  local compatible = binary("tsc", mason)
  binary("tsc", root, "5.9.3")
  vim.env.PATH = root .. ":" .. mason
  assert(workspace("main.ts") == root)
  opts.cmd({}, { root_dir = root })
  assert(vim.deep_equal(argv, { tsc, "--lsp", "--stdio" }), "Mason displaced a compatible project compiler")
  binary("tsc", bin, "5.9.3")
  assert(workspace("main.ts") == root)
  opts.cmd({}, { root_dir = root })
  assert(argv[1] == compatible, "downgraded compiler remained cached")
  vim.fn.writefile({ "#!" .. root .. "/missing-interpreter" }, tsc)
  assert(vim.fn.executable(tsc) == 1)
  assert(workspace("main.ts") == root)
  opts.cmd({}, { root_dir = root })
  assert(argv[1] == compatible, "unlaunchable project compiler blocked Mason fallback")
  -- Print a valid version before stalling so an unbounded wait picks the wrong binary.
  vim.fn.writefile({
    "#!/bin/sh",
    'echo probe >> "$0.log"',
    "echo 'Version 7.0.0'",
    '[ -f "$0.ready" ] || exec /bin/sleep 3',
  }, tsc)
  assert(workspace("main.ts") == root)
  opts.cmd({}, { root_dir = root })
  assert(argv[1] == compatible, "stalled project compiler blocked Mason fallback")
  assert(workspace("second.ts") == root)
  assert(#vim.fn.readfile(tsc .. ".log") == 1, "stalled compiler was probed again immediately")
  vim.fn.writefile({}, tsc .. ".ready")
  vim.wait(2100)
  opts.cmd({}, { root_dir = root })
  assert(argv[1] == tsc, "transient probe failure never expired")
  vim.fn.delete(tsc)
  assert(workspace("nested/ts/main.ts") == root .. "/nested/ts")
  opts.cmd({}, { root_dir = root .. "/nested/ts" })
  assert(vim.deep_equal(argv, { compatible, "--lsp", "--stdio" }), "older global tsc hid Mason's compiler")
  vim.fn.delete(compatible)
  local replacement = binary("tsc", root)
  assert(workspace("main.ts") == root)
  opts.cmd({}, { root_dir = root })
  assert(argv[1] == replacement, "same workspace reused the removed project compiler")
  assert(workspace("nested/ts/main.ts") == root .. "/nested/ts")
  opts.cmd({}, { root_dir = root .. "/nested/ts" })
  assert(vim.fn.exepath(argv[1]) == replacement, "removed Mason compiler remained cached")
  assert(workspace("nested/ts/sub/main.ts") == nil, "Mason fallback masked Deno")
  vim.fn.delete(replacement)
  assert(workspace("main.ts") == nil, "workspace attached without a compatible compiler")
  local tsgo = binary("tsgo")
  assert(workspace("main.ts") == root)
  opts.cmd({}, { root_dir = root })
  assert(argv[1] == tsgo, "project tsgo fallback was skipped")
end, debug.traceback)
vim.fn.delete(root, "rf")
assert(ok, err)
