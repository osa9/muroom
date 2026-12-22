#!/bin/sh
# Builds svg.wasm in Docker with the locked versions of its dependencies.
set -eu
cd "$(dirname "$0")/.."
docker build -q -t muse-room-standalone-build - >/dev/null <<'D'
FROM rust:1.99.1-slim
RUN rustup target add wasm32-unknown-unknown && rustup component add rust-src
D
docker run --rm -v "$PWD:/w" -v muse-room-standalone-cargo:/usr/local/cargo/registry -v muse-room-standalone-svg:/t -w /w/svg -e CARGO_TARGET_DIR=/t muse-room-standalone-build \
  sh -c 'cargo build --release --target wasm32-unknown-unknown && cp /t/wasm32-unknown-unknown/release/svg.wasm /w/src/render/svg.wasm'
ls -l src/render/svg.wasm
