#!/bin/sh
# Install the luoqing94/t3code Linux CLI (shellMode fork).
# Leaves official pingdotgg/t3code and ~/.t3 alone.
#
#   curl -fsSL https://raw.githubusercontent.com/luoqing94/t3code/feat/shell-mode/scripts/install-fork.sh | sh
#   export PATH="$HOME/.t3-shell/bin:$PATH"
#   t3 --version
#
# Environment:
#   T3CODE_FORK_REPO         owner/repo (default: luoqing94/t3code)
#   T3CODE_VERSION           exact version, e.g. 0.1.13-shell.1
#                            (default: latest GitHub Release on the fork)
#   T3CODE_HOME              default: ~/.t3-shell
#   T3CODE_INSTALL_BIN_DIR   default: ~/.t3-shell/bin
#   T3CODE_RELEASE_BASE_URL  default: https://github.com/<fork>/releases/download
#   T3CODE_INSTALL_SH_URL    override for the official scripts/install.sh
set -eu

repo="${T3CODE_FORK_REPO:-luoqing94/t3code}"
export T3CODE_HOME="${T3CODE_HOME:-$HOME/.t3-shell}"
export T3CODE_INSTALL_BIN_DIR="${T3CODE_INSTALL_BIN_DIR:-$HOME/.t3-shell/bin}"
export T3CODE_RELEASE_BASE_URL="${T3CODE_RELEASE_BASE_URL:-https://github.com/${repo}/releases/download}"

fail() {
  printf '\nt3-fork install: %s\n' "$1" >&2
  exit 1
}

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL -H "Accept: ${3:-*/*}" "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget -q --header="Accept: ${3:-*/*}" -O "$2" "$1"
  else
    fail "curl or wget is required"
  fi
}

tmp=""
tmp_sh=""
cleanup() {
  status=$?
  [ -n "${tmp:-}" ] && rm -f "$tmp"
  [ -n "${tmp_sh:-}" ] && rm -f "$tmp_sh"
  return "$status"
}
trap cleanup EXIT
trap 'trap - EXIT; cleanup; trap - INT; kill -INT $$' INT
trap 'trap - EXIT; cleanup; trap - TERM; kill -TERM $$' TERM
trap 'trap - EXIT; cleanup; trap - HUP; kill -HUP $$' HUP

if [ -z "${T3CODE_VERSION:-}" ]; then
  tmp="$(mktemp)"
  if ! fetch "https://github.com/${repo}/releases/latest" "$tmp" application/json; then
    rm -f "$tmp"
    tmp=""
    fail "no GitHub Release on ${repo} yet. Enable Actions, push a tag like v0.1.13-shell.1, wait for Fork CLI release to finish, then retry."
  fi
  T3CODE_VERSION="$(sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p' "$tmp" | head -n 1)"
  rm -f "$tmp"
  tmp=""
  [ -n "$T3CODE_VERSION" ] || fail "could not read the latest fork release tag; set T3CODE_VERSION"
fi
export T3CODE_VERSION

self_dir=
case "$0" in
  */install-fork.sh | install-fork.sh)
    self_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
    ;;
esac

if [ -n "$self_dir" ] && [ -f "$self_dir/install.sh" ]; then
  exec sh "$self_dir/install.sh"
fi

tmp_sh="$(mktemp)"
install_sh_url="${T3CODE_INSTALL_SH_URL:-https://raw.githubusercontent.com/${repo}/v${T3CODE_VERSION}/scripts/install.sh}"
if ! fetch "$install_sh_url" "$tmp_sh"; then
  fallback="https://raw.githubusercontent.com/${repo}/feat/shell-mode/scripts/install.sh"
  fetch "$fallback" "$tmp_sh" || fail "could not download scripts/install.sh from ${repo}"
fi
sh "$tmp_sh"
