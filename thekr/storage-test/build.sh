#!/bin/sh
# Packages both versions of the storage test into release/.
set -e
cd "$(dirname "$0")"
ARES="${ARES:-../tv/node_modules/.bin/ares-package}"
rm -rf dist
for v in 1.0.0 1.0.1; do
  mkdir -p "dist/$v"
  cp -r app service "dist/$v/"
  sed -i.bak "s/\"version\": \"1.0.0\"/\"version\": \"$v\"/" "dist/$v/app/appinfo.json" "dist/$v/service/package.json"
  rm "dist/$v/app/appinfo.json.bak" "dist/$v/service/package.json.bak"
  "$ARES" "dist/$v/app" "dist/$v/service" -o release
done
