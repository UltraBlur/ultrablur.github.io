#!/usr/bin/env bash
# 构建性能基线用的生产站点：独立目录、minify、fingerprint，与 hugo server 无关。
# 用法：bash scripts/perf/build.sh [目标目录]
set -euo pipefail
cd "$(dirname "$0")/../.."
dest="${1:-.tmp/perf-build}"
rm -rf "$dest"
hugo --gc --minify --destination "$dest" >/dev/null
echo "构建完成：$dest ($(du -sh "$dest" | cut -f1))"
