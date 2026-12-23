#!/usr/bin/env sh
# Install a SHA-256 verified prebuilt creditia-core binary for Linux or macOS.
# Designed for ephemeral cloud containers and headless CI environments.
set -eu

REPO="${CREDITIA_REPO:-WroughtMind/creditia}"
INSTALL_DIR="${CREDITIA_INSTALL_DIR:-${HOME:-.}/.local/bin}"
OS="${CREDITIA_OS:-$(uname -s)}"
ARCH="${CREDITIA_ARCH:-$(uname -m)}"

case "$OS" in
  Linux)
    case "$ARCH" in
      x86_64|amd64) TARGET="x86_64-unknown-linux-gnu" ;;
      aarch64|arm64) TARGET="aarch64-unknown-linux-gnu" ;;
      *)
        echo "error: unsupported Linux architecture: $ARCH" >&2
        echo "Fallback: cargo install --git https://github.com/$REPO creditia-cli" >&2
        exit 1
        ;;
    esac
    ;;
  Darwin)
    case "$ARCH" in
      arm64|aarch64) TARGET="aarch64-apple-darwin" ;;
      x86_64) TARGET="x86_64-apple-darwin" ;;
      *)
        echo "error: unsupported macOS architecture: $ARCH" >&2
        echo "Fallback: cargo install --git https://github.com/$REPO creditia-cli" >&2
        exit 1
        ;;
    esac
    ;;
  *)
    echo "error: unsupported operating system: $OS" >&2
    echo "Fallback: cargo install --git https://github.com/$REPO creditia-cli" >&2
    exit 1
    ;;
esac

ASSET="creditia-core-${TARGET}"

if [ -n "${CREDITIA_RELEASE_BASE_URL:-}" ]; then
  BASE_URL="${CREDITIA_RELEASE_BASE_URL%/}"
elif [ -n "${CREDITIA_VERSION:-}" ]; then
  case "$CREDITIA_VERSION" in
    v*) TAG="$CREDITIA_VERSION" ;;
    *) TAG="v$CREDITIA_VERSION" ;;
  esac
  BASE_URL="https://github.com/${REPO}/releases/download/${TAG}"
else
  BASE_URL="https://github.com/${REPO}/releases/latest/download"
fi

download() {
  url="$1"
  dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$url" -o "$dest"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$dest" "$url"
  else
    echo "error: curl or wget is required to download creditia-core" >&2
    exit 1
  fi
}

sha256_file() {
  file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{print tolower($1)}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file" | awk '{print tolower($1)}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$file" | awk '{print tolower($NF)}'
  else
    echo "error: sha256sum, shasum, or openssl is required to verify SHA256SUMS" >&2
    exit 1
  fi
}

TMP_DIR=""
cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT INT TERM

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/creditia-core-XXXXXX")"
SUMS_FILE="${TMP_DIR}/SHA256SUMS"
BIN_FILE="${TMP_DIR}/${ASSET}"

if ! download "${BASE_URL}/SHA256SUMS" "$SUMS_FILE"; then
  echo "error: failed to download ${BASE_URL}/SHA256SUMS" >&2
  exit 1
fi

EXPECTED="$(tr -d '\r' < "$SUMS_FILE" | awk -v asset="$ASSET" '
  NF >= 2 {
    name = $2
    sub(/^\*/, "", name)
    if (name == asset) {
      print tolower($1)
      exit
    }
  }
')"

if [ -z "$EXPECTED" ] || ! printf '%s' "$EXPECTED" | grep -Eq '^[0-9a-f]{64}$'; then
  echo "error: SHA256SUMS does not contain a valid SHA-256 entry for ${ASSET}" >&2
  exit 1
fi

if ! download "${BASE_URL}/${ASSET}" "$BIN_FILE"; then
  echo "error: failed to download ${BASE_URL}/${ASSET}" >&2
  exit 1
fi

ACTUAL="$(sha256_file "$BIN_FILE")"
if [ "$ACTUAL" != "$EXPECTED" ]; then
  echo "error: SHA-256 mismatch for ${ASSET} (expected ${EXPECTED}, got ${ACTUAL})" >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
chmod 0755 "$BIN_FILE"
mv "$BIN_FILE" "${INSTALL_DIR}/creditia-core"

echo "Installed creditia-core (${TARGET}) to ${INSTALL_DIR}/creditia-core"
case ":${PATH:-}:" in
  *":${INSTALL_DIR}:"*) ;;
  *) echo "Add ${INSTALL_DIR} to PATH or invoke ${INSTALL_DIR}/creditia-core directly." >&2 ;;
esac
