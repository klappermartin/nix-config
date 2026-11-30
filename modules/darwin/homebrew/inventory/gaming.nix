{
  homebrew.casks = [
    # nixpkgs Steam is Linux-only; these macOS clients need Homebrew.
    "steam"
    # Riot's installer does not publish a sha256 and requires manual completion.
    {
      name = "league-of-legends";
      args.require_sha = false;
    }
    # This cask does not publish a sha256.
    {
      name = "nvidia-geforce-now";
      greedy = true;
      args.require_sha = false;
    }
  ];
}
