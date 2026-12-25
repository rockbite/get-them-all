#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
outdir=src/game/crowd/native
temporary=$(mktemp)
trap 'rm -f "$temporary"' EXIT

# Generated modules are checked in so regular web and mobile builds use Node alone.
# To rebuild, install the wasm32-unknown-unknown standard library with rustup.
for kernel in approach wheel; do
  rustc --target wasm32-unknown-unknown --crate-type=cdylib --edition=2021 \
    -C opt-level=3 -C lto=fat -C panic=abort -C link-arg=--strip-all \
    "$outdir/$kernel.rs" -o "$temporary"
  node --input-type=module - "$temporary" "$outdir/${kernel}Wasm.ts" "$kernel" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const [input, output, kernel] = process.argv.slice(2);
const source = '// Generated from ' + kernel + '.rs by tools/build-walker-sim.sh.\n';
writeFileSync(output, source + 'export default "' + readFileSync(input).toString('base64') + '";\n');
JS
done
