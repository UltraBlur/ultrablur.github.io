#!/usr/bin/env bash
# 构建性能基线用的生产站点：独立目录、minify、fingerprint，与 hugo server 无关。
# 用法：bash scripts/perf/build.sh [目标目录]
set -euo pipefail
cd "$(dirname "$0")/../.."
dest="${1:-.tmp/perf-build}"
# 绝不清理调用者提供的路径，包括隐藏文件和符号链接。
if [[ -L "$dest" || ( -e "$dest" && ! -d "$dest" ) ]]; then
  echo "目标必须是普通目录：$dest" >&2
  exit 2
fi
mkdir -p -- "$dest"
shopt -s nullglob dotglob
entries=("$dest"/*)
if (( ${#entries[@]} )); then
  echo "目标目录非空，请指定新的构建目录：$dest" >&2
  exit 2
fi
hugo --gc --minify --destination "$dest" >/dev/null
echo "构建完成：$dest ($(du -sh "$dest" | cut -f1))"
