#!/bin/bash
# Usage: install-local-build.sh <path/to/T3-Code-*.dmg>
# Backs up the thread database, stages the app from the DMG, then hands off to a detached swap
# that quits the running app, moves it aside, installs the new one and relaunches it.

set -euo pipefail

dmg="${1:-}"
if [ -z "$dmg" ] || [ ! -f "$dmg" ]; then
  echo "usage: install-local-build.sh <path/to/T3-Code-*.dmg>" >&2
  exit 2
fi

backup_dir="${T3_BACKUP_DIR:-$HOME/t3-backups}"
stamp="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$backup_dir"

database="$HOME/.t3/userdata/statev2.sqlite"
if [ -f "$database" ]; then
  sqlite3 "file:$database?mode=ro" ".backup '$backup_dir/statev2-$stamp.sqlite'"
  sqlite3 "$backup_dir/statev2-$stamp.sqlite" "pragma quick_check;" | grep -qx ok
  rm -f "$backup_dir/statev2-$stamp.sqlite-shm" "$backup_dir/statev2-$stamp.sqlite-wal"
  echo "backed up threads to $backup_dir/statev2-$stamp.sqlite"
fi

mount_point="$(mktemp -d)"
hdiutil attach -nobrowse -readonly -mountpoint "$mount_point" "$dmg" >/dev/null 2>&1
app_name="$(cd "$mount_point" && ls -d *.app | head -1)"
staged_dir="$backup_dir/staged-$stamp"
mkdir -p "$staged_dir"
ditto "$mount_point/$app_name" "$staged_dir/$app_name"
hdiutil detach "$mount_point" >/dev/null 2>&1
rmdir "$mount_point"

bundle_id="$(defaults read "$staged_dir/$app_name/Contents/Info.plist" CFBundleIdentifier)"
version="$(defaults read "$staged_dir/$app_name/Contents/Info.plist" CFBundleShortVersionString)"
installed="/Applications/$app_name"
log="$backup_dir/install-$stamp.log"

existing_apps=()
for candidate in /Applications/*.app; do
  candidate_id="$(defaults read "$candidate/Contents/Info.plist" CFBundleIdentifier 2>/dev/null || true)"
  if [ "$candidate_id" = "$bundle_id" ]; then existing_apps+=("$candidate"); fi
done

swap_script="$backup_dir/swap-$stamp.sh"
{
  echo '#!/bin/bash'
  echo "exec >>\"$log\" 2>&1"
  printf 'existing_apps=('; printf '%q ' ${existing_apps[@]+"${existing_apps[@]}"}; echo ')'
  printf 'installed=%q\nstaged=%q\nbackup_dir=%q\nstamp=%q\nbundle_id=%q\nversion=%q\nstaged_dir=%q\n' \
    "$installed" "$staged_dir/$app_name" "$backup_dir" "$stamp" "$bundle_id" "$version" "$staged_dir"
  cat <<'EOF_SWAP'
running() {
  local app
  for app in "${existing_apps[@]}"; do
    ps -axo comm | grep -qF "$app/Contents/MacOS/" && return 0
  done
  return 1
}
echo "$(date) quitting $bundle_id"
sleep 3
osascript -e "tell application id \"$bundle_id\" to quit" || true
for _ in $(seq 1 90); do
  running || break
  sleep 1
done
if running; then
  echo "$(date) app still running after 90s; nothing changed"
  exit 1
fi
moved=()
for app in "${existing_apps[@]}"; do
  name="$(basename "$app" .app)"
  mv "$app" "$backup_dir/$name before-$stamp.app" && moved+=("$app")
done
if ! mv "$staged" "$installed"; then
  echo "$(date) install failed; restoring the previous app"
  for app in "${moved[@]}"; do mv "$backup_dir/$(basename "$app" .app) before-$stamp.app" "$app"; done
  [ ${#moved[@]} -gt 0 ] && open "${moved[0]}"
  exit 1
fi
xattr -dr com.apple.quarantine "$installed" 2>/dev/null || true
rmdir "$staged_dir" 2>/dev/null || true
echo "$(date) installed $version at $installed; previous apps kept in $backup_dir"
open "$installed"
EOF_SWAP
} >"$swap_script"
chmod +x "$swap_script"

echo "installing $app_name $version; the app quits and reopens in a few seconds"
echo "log: $log"
for app in ${existing_apps[@]+"${existing_apps[@]}"}; do
  echo "rollback: quit the app, delete \"$installed\", then mv \"$backup_dir/$(basename "$app" .app) before-$stamp.app\" \"$app\""
done
nohup /bin/bash "$swap_script" </dev/null >/dev/null 2>&1 &
disown
