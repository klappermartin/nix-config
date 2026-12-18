return {
  "christoomey/vim-tmux-navigator",
  init = function()
    vim.g.tmux_navigator_no_mappings = 1
  end,
  keys = {
    { "<C-h>", "<cmd>TmuxNavigateLeft<cr>", desc = "Go to Left Window or Pane" },
    { "<C-j>", "<cmd>TmuxNavigateDown<cr>", desc = "Go to Lower Window or Pane" },
    { "<C-k>", "<cmd>TmuxNavigateUp<cr>", desc = "Go to Upper Window or Pane" },
    { "<C-l>", "<cmd>TmuxNavigateRight<cr>", desc = "Go to Right Window or Pane" },
    { "<C-\\>", "<cmd>TmuxNavigatePrevious<cr>", desc = "Go to Previous Window or Pane" },
  },
}
