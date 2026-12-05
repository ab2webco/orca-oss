#!/usr/bin/env bash
set -euo pipefail

# Points apt's Canonical archive and security sources at a mirror under another domain.
# Why (2026-11-11): runners could not resolve any *.ubuntu.com host, so every mirror in
# the image's list failed together. Shared by ci-apt.sh and the CI Dockerfiles.
# Why perl: GNU and BSD sed disagree on -i, and the tests run this on macOS too.

root=''
if [ "${1:-}" = '--root' ]; then
  root=${2:?'Usage: apt-mirror-fallback.sh [--root DIR]'}
fi
mirror=${APT_FALLBACK_MIRROR:-http://mirrors.edge.kernel.org/ubuntu/}
canonical='https?://([a-z0-9-]+\.)*(archive|security)\.ubuntu\.com/ubuntu/?'

# Why (2026-11-19): a runner image listed no Ubuntu archive at all, so the rewrite left apt with no
# source for build-essential. indextargets lists only fetched indexes, named after the URIs, so it
# is read before the rewrite renames them.
add_source=''
codename=$(sed -n 's/^UBUNTU_CODENAME=//p' "$root/etc/os-release" 2> /dev/null | tr -d '"' || true)
if [ -z "$codename" ]; then
  :
elif ! targets=$(apt-get ${root:+-o "Dir=$root"} indextargets \
  --format '$(RELEASE) $(COMPONENT) $(IDENTIFIER)'); then
  echo 'apt-get indextargets failed; not adding an Ubuntu apt source' >&2
elif ! grep -qx "$codename universe Packages" <<< "$targets"; then
  add_source=yes
fi

mirror_list="$root/etc/apt/apt-mirrors.txt"
if [ -f "$mirror_list" ]; then
  printf '%s\tpriority:1\n' "$mirror" > "$mirror_list"
fi

for sources in "$root/etc/apt/sources.list" "$root"/etc/apt/sources.list.d/*.sources \
  "$root"/etc/apt/sources.list.d/*.list; do
  [ -f "$sources" ] || continue
  MIRROR="$mirror" perl -pi -e "s#$canonical#\$ENV{MIRROR}#g" "$sources"
done

echo "apt sources now use $mirror" >&2
[ -n "$add_source" ] || exit 0
added="$root/etc/apt/sources.list.d/orca-ubuntu-fallback.sources"
mkdir -p "$(dirname "$added")"
{
  echo 'Types: deb'
  echo "URIs: $mirror"
  echo "Suites: $codename $codename-updates $codename-security"
  echo 'Components: main universe'
  keyring=/usr/share/keyrings/ubuntu-archive-keyring.gpg
  if [ -f "$root$keyring" ]; then
    echo "Signed-By: $keyring"
  fi
} > "$added"
echo "no Ubuntu apt source on this image; added ${added#"$root"} for $codename on $mirror" >&2
