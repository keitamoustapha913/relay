#!/usr/bin/env bash
# Install into the current user's home. Keep the active release until the new one passes its checks.
set -eo pipefail

install_relay() (
  case "$(uname -s)" in Linux|Darwin) ;; *) echo "Relay needs Linux, macOS or WSL." >&2; exit 1 ;; esac
  case "${1:-}" in ""|--local) ;; *) echo "Usage: bash install.sh [--local]" >&2; exit 1 ;; esac
  local base="$HOME/.local/share/relay" bin="$HOME/.local/bin"
  local target="$base/current/scripts/relay"
  if [[ -e "$bin/relay" || -L "$bin/relay" ]]; then
    [[ "$(readlink "$bin/relay" || true)" == "$target" ]] || {
      echo "Another program already owns $bin/relay. No changes made." >&2; exit 1;
    }
  fi
  if [[ -e "$base" && ! -f "$base/.relay-install" ]]; then
    echo "Unmanaged installation at $base. No changes made." >&2; exit 1
  fi
  command -v git >/dev/null || { echo "Install Git first." >&2; exit 1; }
  umask 077
  mkdir -p "$bin" "$base/releases"
  touch "$base/.relay-install"
  local stage
  stage=$(mktemp -d "$base/releases/build.XXXXXXXX")
  trap 'if [[ -n "$stage" ]]; then rm -r -- "$stage"; fi' EXIT
  if [[ "${1:-}" == --local ]]; then
    local source_dir
    source_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
    cp -R "$source_dir"/{src,scripts,install.sh,package.json,package-lock.json,.nvmrc} "$stage/"
  else
    git clone --quiet --depth 1 --branch main https://github.com/keitamoustapha913/relay.git "$stage"
  fi
  cd "$stage"
  if ! node -e 'process.exit(+process.versions.node.split(".")[0] < 24 ? 1 : 0)' 2>/dev/null || ! command -v npm >/dev/null; then
    export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
    if [[ ! -s "$NVM_DIR/nvm.sh" ]]; then
      echo "Installing Node Version Manager..."
      git -c advice.detachedHead=false clone --quiet --depth 1 --branch v0.42.0 https://github.com/nvm-sh/nvm.git "$NVM_DIR"
    fi
    . "$NVM_DIR/nvm.sh" --no-use
    nvm install 24
  fi
  dirname "$(node -p 'process.execPath')" > node-bin
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund
  node node_modules/@openai/codex/bin/codex.js --version
  node src/agent.ts --version
  chmod +x scripts/relay scripts/inspect-codex.mjs
  node scripts/check-idle.mjs
  local old
  old=$(readlink "$base/current" || true)
  ln -s "$stage" "$stage.next"
  node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$stage.next" "$base/current"
  stage=""
  if [[ ! -L "$bin/relay" ]]; then ln -s "$target" "$bin/relay"; fi
  if [[ "$old" == "$base"/releases/build.* && "$(dirname "$old")" == "$base/releases" && -f "$old/scripts/relay" ]]; then
    rm -r -- "$old"
  fi
  local profile="$HOME/.bashrc"
  case "${SHELL:-}" in */zsh) profile="$HOME/.zshrc" ;; */bash) [[ "$(uname -s)" != Darwin ]] || profile="$HOME/.bash_profile" ;; esac
  if [[ ":$PATH:" != *":$bin:"* ]]; then
    if ! grep -Fq '# Relay command path' "$profile" 2>/dev/null; then
      printf '\n# Relay command path\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "$profile"
    fi
    echo 'Open a new terminal or run export PATH="$HOME/.local/bin:$PATH"'
  fi
  echo 'Relay is ready. Run relay in a project folder. Use relay login if you need to sign in.'
)
install_relay "$@"
