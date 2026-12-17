return {
  { "mason-org/mason.nvim", opts = { PATH = "append" } },
  {
    "mfussenegger/nvim-lint",
    optional = true,
    opts = {
      linters = {
        statix = {
          condition = function()
            return vim.fn.executable("statix") == 1
          end,
        },
      },
    },
  },
  {
    "neovim/nvim-lspconfig",
    opts = {
      inlay_hints = { enabled = false },
      servers = {
        elixirls = { mason = vim.fn.executable("elixir-ls") == 0 },
        gopls = { mason = vim.fn.executable("gopls") == 0 },
        pyright = { mason = vim.fn.executable("pyright-langserver") == 0 },
        ruff = { mason = vim.fn.executable("ruff") == 0 },
        nil_ls = { enabled = false },
        nixd = { mason = false }, -- provided by the Nix profile
      },
      setup = {
        tsc = function(_, opts)
          local function effect_binary(root)
            local path = vim.fs.joinpath(root, "node_modules/.bin/effect-tsgo")
            return vim.fn.executable(path) == 1 and path or vim.fn.exepath("effect-tsgo")
          end
          local probes = {}
          local function supports_lsp(path)
            local stat = vim.uv.fs_stat(path)
            if not stat or vim.fn.executable(path) ~= 1 then
              probes[path] = nil
              return false
            end
            -- Reuse version probes across buffers, but not across package updates.
            local stamp = { stat.dev, stat.ino, stat.ctime, stat.mtime, stat.size }
            local cached = probes[path]
            if cached and (not cached.retry_at or vim.uv.hrtime() < cached.retry_at) and vim.deep_equal(cached.stamp, stamp) then
              return cached.supported
            end
            local ok, process = pcall(vim.system, { path, "--version" }, { text = true })
            local result = ok and process:wait(1000)
            if not result or result.code ~= 0 then
              -- Avoid another blocking probe during startup, but retry transient failures after two seconds.
              probes[path] = { stamp = stamp, supported = false, retry_at = vim.uv.hrtime() + 2e9 }
              return false
            end
            local version = vim.version.parse(result.stdout or "")
            local supported = version ~= nil and version.major >= 7
            probes[path] = { stamp = stamp, supported = supported }
            return supported
          end
          -- Cache version probes, not the winning path: dependencies can change
          -- between LSP starts in the same workspace.
          local function find_compiler(root)
            for _, name in ipairs({ "tsc", "tsgo" }) do
              for _, path in ipairs({
                vim.fs.joinpath(root, "node_modules/.bin", name),
                vim.fn.exepath(name),
                vim.fs.joinpath(vim.fn.stdpath("data"), "mason/bin", name),
              }) do
                if path ~= "" and supports_lsp(path) then
                  return path
                end
              end
            end
          end
          opts.root_dir = function(bufnr, on_dir)
            -- Check Deno boundaries before probing any project compiler.
            local locks = { "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock" }
            local project = vim.fs.root(bufnr, { locks, ".git" })
            local root = project or vim.fn.getcwd()
            local deno = vim.fs.root(bufnr, { { "deno.json", "deno.jsonc" } })
            local deno_lock = vim.fs.root(bufnr, "deno.lock")
            if (deno and (not project or #deno >= #project)) or (deno_lock and (not project or #deno_lock > #project)) then
              return
            end
            if effect_binary(root) ~= "" or find_compiler(root) then
              return on_dir(root)
            end
            vim.notify("tsc: no binary supporting `--lsp` found (requires TypeScript 7.0+)", vim.log.levels.WARN)
          end
          opts.cmd = function(dispatchers, config)
            local root = config.root_dir
            local effect = effect_binary(root)
            if effect ~= "" then
              local ok, client = pcall(vim.lsp.rpc.start, { effect, "tsc", "--lsp", "--stdio" }, dispatchers, { cwd = root })
              if ok then
                return client
              end
              local fallback = find_compiler(root)
              if not fallback then
                error(client)
              end
              return vim.lsp.rpc.start({ fallback, "--lsp", "--stdio" }, dispatchers)
            end
            local compiler = assert(find_compiler(root), "No compatible TypeScript compiler available in " .. root)
            return vim.lsp.rpc.start({ compiler, "--lsp", "--stdio" }, dispatchers)
          end
        end,
      },
    },
  },
}
