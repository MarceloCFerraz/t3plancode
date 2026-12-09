#!/bin/bash
# Source this before `vp run dist:desktop:dmg:arm64` on macOS: it puts the pinned Node, a pnpm
# electron-builder can spawn, and a real Python for node-gyp ahead of version-manager shims.

repo_root="$(git rev-parse --show-toplevel 2>/dev/null)"
if [ -z "$repo_root" ]; then
  echo "build-env: run from inside the t3code checkout" >&2
  return 1 2>/dev/null || exit 1
fi

node_version="$(node -p "require('$repo_root/package.json').engines.node" 2>/dev/null)"
pnpm_version="$(node -p "require('$repo_root/package.json').packageManager.split('@')[1]" 2>/dev/null)"

node_bin=""
for candidate in \
  "$HOME/.local/share/fnm/node-versions/v$node_version/installation/bin" \
  "$HOME/.nvm/versions/node/v$node_version/bin" \
  "$HOME/.asdf/installs/nodejs/$node_version/bin"; do
  if [ -x "$candidate/node" ]; then node_bin="$candidate"; break; fi
done
if [ -z "$node_bin" ]; then
  echo "build-env: Node $node_version not found; install it (e.g. fnm install $node_version)" >&2
  return 1 2>/dev/null || exit 1
fi

pnpm_dir="$HOME/.cache/node/corepack/v1/pnpm/$pnpm_version"
pnpm_native="$pnpm_dir/pnpm-native"
if [ ! -x "$pnpm_dir/pnpm" ]; then
  COREPACK_ENABLE_DOWNLOAD_PROMPT=0 corepack "pnpm@$pnpm_version" -v >/dev/null 2>&1
fi
if [ ! -x "$pnpm_native" ] && [ -x "$pnpm_dir/pnpm" ]; then
  "$pnpm_dir/pnpm" -v >/dev/null 2>&1
fi
if [ ! -x "$pnpm_native" ]; then
  echo "build-env: could not fetch pnpm $pnpm_version; run: corepack pnpm@$pnpm_version -v, then $pnpm_dir/pnpm -v" >&2
  return 1 2>/dev/null || exit 1
fi
shim_dir="${TMPDIR:-/tmp}/t3-build-shims"
mkdir -p "$shim_dir"
ln -sf "$pnpm_native" "$shim_dir/pnpm"

python_bin=""
for candidate in $(ls -d "$HOME"/.asdf/installs/python/3.*/bin/python3 2>/dev/null | sort -rV) \
  /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
  if "$candidate" --version >/dev/null 2>&1; then python_bin="$candidate"; break; fi
done
if [ -z "$python_bin" ]; then
  echo "build-env: no working python3 found for node-gyp" >&2
  return 1 2>/dev/null || exit 1
fi

export PATH="$shim_dir:$node_bin:$(dirname "$python_bin"):$repo_root/node_modules/.bin:$PATH"
export PYTHON="$python_bin"
export npm_config_python="$python_bin"

echo "build-env: node $(node -v), pnpm $(pnpm -v), python $("$PYTHON" --version 2>&1 | cut -d' ' -f2), rustc $(rustc --version 2>/dev/null | cut -d' ' -f2)"
