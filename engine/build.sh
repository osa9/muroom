#!/bin/sh
# Builds engine.wasm in Docker, so nothing is installed on this machine.
# Threads need the standard library compiled with atomics, hence -Zbuild-std.
set -eu
cd "$(dirname "$0")/.."
docker build -q -t muse-room-standalone-build - >/dev/null <<'D'
FROM rust:1.99.1-slim
RUN rustup target add wasm32-unknown-unknown && rustup component add rust-src
D
docker run --rm -v "$PWD:/w" -v muse-room-standalone-cargo:/usr/local/cargo/registry -v muse-room-standalone-target:/t -w /w/engine -e CARGO_TARGET_DIR=/t -e RUSTC_BOOTSTRAP=1 \
  -e RUSTFLAGS="-C target-feature=+atomics,+bulk-memory,+mutable-globals,+simd128,+relaxed-simd -C link-arg=--shared-memory -C link-arg=--import-memory -C link-arg=--max-memory=1073741824 -C link-arg=--export=__wasm_init_tls -C link-arg=--export=__tls_size -C link-arg=--export=__tls_align -C link-arg=--export=__tls_base -C link-arg=--export=__stack_pointer -C link-arg=--export=__heap_base -C link-arg=-zstack-size=262144" \
  muse-room-standalone-build sh -c 'cargo build --release --target wasm32-unknown-unknown -Z build-std=std,panic_abort && cp /t/wasm32-unknown-unknown/release/engine.wasm /w/src/render/engine.wasm'
ls -l src/render/engine.wasm
