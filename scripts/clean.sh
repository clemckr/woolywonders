#!/bin/bash

cd "$(dirname "$0")/.." || exit 1

rm -f pnpm-lock.yaml
find . -type d -name node_modules -prune -exec rm -rf {} +
