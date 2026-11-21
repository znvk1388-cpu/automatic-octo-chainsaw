#!/usr/bin/env bash
# 日拱一卒 · 部署自动验收：配合 deploy/ACCEPTANCE.md 使用
# 用法：bash deploy/verify.sh [BASE_URL] [DATA_PATH]
#   BASE_URL  默认 http://127.0.0.1:3000；对外域名用 https://你的域名
#   DATA_PATH 提供时（需文件读取权限，root/sudo）额外检查数据文件权限
# 逐项输出 ✓/✗，全部通过退出码为 0；任何必检项失败退出码为 1。
set -uo pipefail

BASE="${1:-http://127.0.0.1:3000}"
DATA_PATH="${2:-}"
pass=0
fail=0

ok()  { printf '  ✓ %s\n' "$1"; pass=$((pass+1)); }
bad() { printf '  ✗ %s\n' "$1"; fail=$((fail+1)); }
code() { curl -s -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || echo 000; }

printf '[rigongyizhu] 自动验收：%s\n\n' "$BASE"

command -v curl >/dev/null 2>&1 || { printf '未找到 curl，无法验收\n'; exit 2; }

H="$(curl -fsS "$BASE/api/health" 2>/dev/null || true)"
case "$H" in
  *'"ok":true'*) ok "健康检查 /api/health";;
  *) bad "健康检查 /api/health 返回异常";;
esac

HOME_CODE="$(code "$BASE/")"
if [ "$HOME_CODE" = "200" ]; then ok "首页可访问（200）"; else bad "首页返回 $HOME_CODE"; fi

DATA_CODE="$(code "$BASE/data.json")"
if [ "$DATA_CODE" = "404" ]; then ok "data.json 不可外网下载（404）"; else bad "data.json 返回 $DATA_CODE（必须 404）"; fi

PKG_CODE="$(code "$BASE/package.json")"
if [ "$PKG_CODE" = "404" ]; then ok "package.json 不可外网下载（404）"; else bad "package.json 返回 $PKG_CODE"; fi

if [ -n "$DATA_PATH" ]; then
  if [ -f "$DATA_PATH" ]; then
    MODE="$(stat -c '%a' "$DATA_PATH" 2>/dev/null || echo '?')"
    if [ "$MODE" = "600" ]; then ok "数据文件权限 0600"; else bad "数据文件权限为 $MODE（建议 0600）"; fi
  else
    bad "数据文件不存在：$DATA_PATH"
  fi
fi

if command -v systemctl >/dev/null 2>&1; then
  if systemctl list-timers --no-pager 2>/dev/null | grep -q rigongyizhu-backup; then
    ok "每日备份定时器已启用（rigongyizhu-backup.timer）"
  else
    printf '  · 未检测到备份定时器（手动备份/其它方案请自行确认）\n'
  fi
fi

printf '\n结果：%d 通过，%d 未通过\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
