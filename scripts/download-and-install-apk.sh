#!/usr/bin/env bash
set -euo pipefail

GITHUB_REPO="${GITHUB_REPO:-sudomarc/UNIVIA}"
APK_FILENAME="${APK_FILENAME:-univia.apk}"
APK_URL="${APK_URL:-https://github.com/${GITHUB_REPO}/releases/latest/download/${APK_FILENAME}}"
ANDROID_PACKAGE="com.verifycheck.mobile"
DOWNLOAD_DIR="${DOWNLOAD_DIR:-${HOME}/Downloads}"
APK_PATH="${DOWNLOAD_DIR}/${APK_FILENAME}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info() { echo -e "${BLUE}[INFO]${NC} $*"; }
log_success() { echo -e "${GREEN}[SUCCESS]${NC} $*"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
log_error() { echo -e "${RED}[ERROR]${NC} $*"; }

ADB_TARGET=""

check_adb() {
  if ! command -v adb >/dev/null 2>&1; then
    log_error "adb not found in PATH. Install Android Platform Tools."
    log_info "Ubuntu/Debian: sudo apt install android-tools-adb"
    log_info "macOS: brew install android-platform-tools"
    exit 1
  fi

  mapfile -t devices < <(adb devices | awk 'NR > 1 && $2 == "device" { print $1 }')
  if [ "${#devices[@]}" -eq 0 ]; then
    log_error "No authorized Android device connected."
    log_info "Enable USB debugging, reconnect the phone and accept its RSA prompt."
    log_info "Run 'adb devices' to verify that its state is 'device'."
    exit 1
  fi

  if [ "${#devices[@]}" -gt 1 ]; then
    log_warn "Several Android devices are connected; using the first one: ${devices[0]}."
  fi
  ADB_TARGET="${devices[0]}"
  log_success "ADB ready: ${ADB_TARGET}"
}

download_apk() {
  mkdir -p "$DOWNLOAD_DIR"
  local temporary_path="${APK_PATH}.part"

  log_info "Downloading UNIVIA APK from: $APK_URL"
  if ! curl --fail --location --retry 2 --connect-timeout 15 "$APK_URL" -o "$temporary_path"; then
    rm -f "$temporary_path"
    log_error "APK download failed."
    log_info "Check that a GitHub Release exists for $GITHUB_REPO and contains $APK_FILENAME."
    log_info "Builds from pull-request branches are artifacts; they are not published as Releases."
    exit 1
  fi

  if [ ! -s "$temporary_path" ]; then
    rm -f "$temporary_path"
    log_error "The downloaded APK is empty."
    exit 1
  fi

  mv "$temporary_path" "$APK_PATH"
  local size
  size=$(stat -c%s "$APK_PATH" 2>/dev/null || stat -f%z "$APK_PATH" 2>/dev/null)
  log_success "Downloaded APK (${size} bytes): $APK_PATH"
}

install_apk() {
  log_info "Installing or updating UNIVIA on ${ADB_TARGET}..."
  if adb -s "$ADB_TARGET" install -r "$APK_PATH"; then
    log_success "UNIVIA installed successfully."
  else
    log_error "APK installation failed."
    log_info "Existing app data was not uninstalled or deleted."
    log_info "If Android reports INSTALL_FAILED_UPDATE_INCOMPATIBLE, the APK signing key differs from the installed app. Back up app data before deciding whether to uninstall."
    exit 1
  fi
}

launch_app() {
  log_info "Launching UNIVIA..."
  adb -s "$ADB_TARGET" shell monkey -p "$ANDROID_PACKAGE" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 \
    || log_warn "UNIVIA was installed. Open it manually from the app drawer if it did not launch."
}

main() {
  echo "========================================"
  echo "  UNIVIA APK Download & Install"
  echo "========================================"
  check_adb
  download_apk
  install_apk
  launch_app
  log_success "Done."
}

main "$@"
