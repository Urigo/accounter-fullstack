#!/bin/sh
# Copies what one service needs at run time into a directory: the installed node_modules, and the
# manifest and build output of the service and of every workspace it can import.
#
#   collect-runtime.sh <package folder> <target directory>
#
# Run it after `yarn workspaces focus <service> --production`, which leaves only the packages that
# service depends on.
set -eu
service=$1
target=$2

copy_workspace() {
  mkdir -p "$target/packages/$1"
  cp -R "packages/$1/package.json" "packages/$1/dist" "$target/packages/$1/"
  # The blank official tax forms a generator fills in.
  if [ -d "packages/$1/templates" ]; then
    cp -R "packages/$1/templates" "$target/packages/$1/"
  fi
  # Versions that differ from the hoisted ones live in the workspace's own node_modules.
  if [ -d "packages/$1/node_modules" ]; then
    cp -R "packages/$1/node_modules" "$target/packages/$1/"
  fi
}

copy_workspace "$service"
for link in node_modules/@accounter/*; do
  [ -L "$link" ] || continue
  folder=$(basename "$(readlink "$link")")
  [ "$folder" = "$service" ] || copy_workspace "$folder"
done
cp -R node_modules "$target/node_modules"
