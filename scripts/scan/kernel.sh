#!/usr/bin/env bash
# Builds src/scan/kernel.wasm. Needs `rustup target add wasm32-unknown-unknown`.
set -euo pipefail
cd "$(dirname "$0")/../.."
rustc --edition 2021 --crate-type cdylib --target wasm32-unknown-unknown -C opt-level=3 -C lto=fat -C panic=abort -C strip=symbols \
  -C target-feature=+simd128 -C link-arg=--initial-memory=33554432 -C link-arg=-zstack-size=65536 -C link-arg=--export=__heap_base -o src/scan/kernel.wasm src/scan/kernel.rs
ls -l src/scan/kernel.wasm
