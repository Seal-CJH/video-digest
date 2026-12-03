#!/usr/bin/env bash

set -euo pipefail

REPO="Seal-CJH/video-digest"
DEFAULT_DIR="$HOME/Documents/vistill"
LEGACY_DIR="$HOME/Documents/video-digest"
EXPLICIT_DIR="${1:-${VISTILL_DIR:-${VIDEO_DIGEST_DIR:-}}}"
preserved_legacy_dir=0
if [[ -n "$EXPLICIT_DIR" ]]; then
  INSTALL_DIR="$EXPLICIT_DIR"
elif [[ -f "$DEFAULT_DIR/manifest.json" ]]; then
  INSTALL_DIR="$DEFAULT_DIR"
elif [[ -f "$LEGACY_DIR/manifest.json" ]]; then
  INSTALL_DIR="$LEGACY_DIR"
  preserved_legacy_dir=1
else
  INSTALL_DIR="$DEFAULT_DIR"
fi
LOCAL_ZIP="${VISTILL_ZIP:-${VIDEO_DIGEST_ZIP:-}}"
REF="${VISTILL_REF:-${VIDEO_DIGEST_REF:-}}"
NO_OPEN="${VISTILL_NO_OPEN:-${VIDEO_DIGEST_NO_OPEN:-0}}"

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || fail "'$1' is required to install Vistill."
}

need_cmd unzip

if ((preserved_legacy_dir == 1)); then
  printf 'Found existing Video Digest install at %s; updating in place to preserve your Chrome extension ID, API keys, and local notes.\n' "$INSTALL_DIR"
fi

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/vistill-install.XXXXXX")"
cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

zip_path="$tmp_dir/vistill.zip"
version_label="local"

if [[ -n "$LOCAL_ZIP" ]]; then
  [[ -f "$LOCAL_ZIP" ]] || fail "Archive not found: $LOCAL_ZIP"
  cp "$LOCAL_ZIP" "$zip_path"
elif [[ -n "$REF" ]]; then
  need_cmd curl
  version_label="$REF"
  printf 'Downloading Vistill (%s)...\n' "$REF"
  curl -fsSL "https://github.com/$REPO/archive/refs/heads/$REF.zip" -o "$zip_path"
else
  need_cmd curl
  printf 'Checking latest Vistill release...\n'
  latest_url="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" || true)"
  tag="${latest_url##*/}"
  if [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?$ ]]; then
    asset_url="https://github.com/$REPO/releases/download/$tag/vistill-$tag.zip"
    printf 'Downloading Vistill %s...\n' "$tag"
    if curl -fsSL "$asset_url" -o "$zip_path"; then
      version_label="$tag"
    else
      printf 'Release ZIP unavailable; downloading main branch...\n'
      curl -fsSL "https://github.com/$REPO/archive/refs/heads/main.zip" -o "$zip_path"
      version_label="main"
    fi
  else
    printf 'Downloading Vistill (main)...\n'
    curl -fsSL "https://github.com/$REPO/archive/refs/heads/main.zip" -o "$zip_path"
    version_label="main"
  fi
fi

extract_dir="$tmp_dir/extracted"
mkdir -p "$extract_dir"
unzip -q "$zip_path" -d "$extract_dir"

source_dir=""
if [[ -f "$extract_dir/manifest.json" ]]; then
  source_dir="$extract_dir"
else
  shopt -s nullglob
  subdirs=("$extract_dir"/*)
  shopt -u nullglob
  if ((${#subdirs[@]} == 1)) && [[ -f "${subdirs[0]}/manifest.json" ]]; then
    source_dir="${subdirs[0]}"
  fi
fi

[[ -n "$source_dir" ]] || fail "Downloaded archive does not contain manifest.json."
grep -q '"Vistill"' "$source_dir/manifest.json" || fail "manifest.json is not a Vistill extension package."

is_update=0
if [[ -f "$INSTALL_DIR/manifest.json" ]]; then
  is_update=1
fi

parent_dir="$(dirname "$INSTALL_DIR")"
mkdir -p "$parent_dir"

stage_dir="$parent_dir/.vistill-stage.$$"
backup_dir="$parent_dir/.vistill-backup.$$"
rm -rf "$stage_dir" "$backup_dir"
mkdir -p "$stage_dir"
cp -R "$source_dir"/. "$stage_dir"/

if [[ -e "$INSTALL_DIR" ]]; then
  mv "$INSTALL_DIR" "$backup_dir"
fi

if ! mv "$stage_dir" "$INSTALL_DIR"; then
  if [[ -e "$backup_dir" ]]; then
    mv "$backup_dir" "$INSTALL_DIR" || true
  fi
  fail "Could not move Vistill into $INSTALL_DIR."
fi
rm -rf "$backup_dir"

copied_to_clipboard=0
if [[ "$NO_OPEN" != "1" ]]; then
  if command -v pbcopy >/dev/null 2>&1; then
    printf '%s' "$INSTALL_DIR" | pbcopy && copied_to_clipboard=1 || true
  elif command -v wl-copy >/dev/null 2>&1; then
    printf '%s' "$INSTALL_DIR" | wl-copy && copied_to_clipboard=1 || true
  elif command -v xclip >/dev/null 2>&1; then
    printf '%s' "$INSTALL_DIR" | xclip -selection clipboard && copied_to_clipboard=1 || true
  fi

  if [[ "$(uname -s)" == "Darwin" ]] && command -v open >/dev/null 2>&1; then
    open -R "$INSTALL_DIR" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$parent_dir" >/dev/null 2>&1 || true
  fi
fi

folder_name="$(basename "$INSTALL_DIR")"
printf '\n'
if ((is_update == 1)); then
  printf 'Updated Vistill (%s) in:\n  %s\n' "$version_label" "$INSTALL_DIR"
  if ((preserved_legacy_dir == 1)); then
    printf '  (Kept your existing folder path so Chrome keeps the same extension ID, notes, and API keys.)\n'
  fi
  printf '\nNext step:\n'
  printf '  1. Open chrome://extensions in Chrome.\n'
  printf '  2. Click Reload on the Vistill card, then refresh open video tabs.\n'
  printf '     (Your saved notes and API keys stay intact.)\n'
else
  printf 'Installed Vistill (%s) to:\n  %s\n' "$version_label" "$INSTALL_DIR"
  if ((copied_to_clipboard == 1)); then
    printf '  (Folder path copied to clipboard.)\n'
  fi
  printf '\nNext steps in Chrome (10 seconds):\n'
  printf '  1. Open chrome://extensions and turn on Developer mode.\n'
  printf '  2. Drag the highlighted "%s" folder onto that page\n' "$folder_name"
  printf '     (or click "Load unpacked" and choose the path above).\n'
  printf '  3. Keep this folder in place. Run this same command anytime to update.\n'
fi
