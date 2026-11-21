#!/usr/bin/env bash
# 日拱一卒 · Linux systemd 一键部署脚本
# 用法（root 或 sudo）：
#   APP_DIR=/opt/rigongyizhu DATA_PATH=/var/lib/rigongyizhu/data.json PORT=3000 bash deploy/install.sh
# 脚本只做四件事：检查环境 -> 安装应用文件 -> 注册 systemd 服务 -> 健康检查。
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/rigongyizhu}"
DATA_DIR="$(dirname "${DATA_PATH:-/var/lib/rigongyizhu/data.json}")"
DATA_PATH="${DATA_PATH:-$DATA_DIR/data.json}"
PORT="${PORT:-3000}"
SERVICE="rigongyizhu"
RUN_USER="${RUN_USER:-rigongyizhu}"

log() { printf '[rigongyizhu] %s\n' "$*"; }
die() { printf '[rigongyizhu] 错误：%s\n' "$*" >&2; exit 1; }

# 0) 前置检查
[ "$(id -u)" -eq 0 ] || die "请用 root 或 sudo 运行（需要注册 systemd 服务）"
command -v node >/dev/null 2>&1 || die "未找到 node，请先安装 Node.js 22+（https://nodejs.org）"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 22 ] || die "Node.js 需要 22 或更新版本，当前 $(node -v)"
[ -f "$REPO_DIR/server.js" ] || REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$REPO_DIR/server.js" ] || die "请在仓库目录内运行本脚本"
command -v curl >/dev/null 2>&1 || log "提示：未安装 curl，最后的健康检查将跳过"

# 1) 运行用户与目录
if ! id -u "$RUN_USER" >/dev/null 2>&1; then
  useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$RUN_USER"
  log "已创建系统用户 $RUN_USER"
fi
mkdir -p "$APP_DIR" "$DATA_DIR"

# 2) 安装应用文件（不含 deploy/、tests/、.git）
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
install -m 0644 "$REPO_DIR/package.json" "$REPO_DIR/server.js" "$REPO_DIR/index.html" "$REPO_DIR/sw.js" "$REPO_DIR/manifest.webmanifest" "$APP_DIR/"
cp -r "$REPO_DIR/assets" "$REPO_DIR/src" "$REPO_DIR/vendor" "$APP_DIR/"
chown -R "$RUN_USER:$RUN_USER" "$APP_DIR" "$DATA_DIR"
chmod 750 "$DATA_DIR"

# 3) 注册 systemd 服务
cat > "/etc/systemd/system/$SERVICE.service" <<UNIT
[Unit]
Description=rigongyizhu habit tracker (page + buddy inbox)
After=network.target

[Service]
Type=simple
User=$RUN_USER
Group=$RUN_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=$PORT
Environment=DATA_PATH=$DATA_PATH
ExecStart=$(command -v node) server.js
Restart=always
RestartSec=3
# 加固：只给写数据目录的权限
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DATA_DIR
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null
systemctl restart "$SERVICE"

# 3.5) 每日自动备份（systemd timer）：拷贝 data.json，保留 BACKUP_KEEP_DAYS 天
BACKUP_DIR="${BACKUP_DIR:-/var/backups/rigongyizhu}"
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
mkdir -p "$BACKUP_DIR"
cat > /usr/local/bin/rigongyizhu-backup.sh <<BACKUP
#!/usr/bin/env bash
set -euo pipefail
SRC="\${DATA_PATH:-$DATA_PATH}"
DEST="$BACKUP_DIR"
KEEP="$BACKUP_KEEP_DAYS"
test -f "$SRC" || exit 0
cp "$SRC" "$DEST/rigongyizhu-\$(date +%F).json.tmp" \
  && mv "$DEST/rigongyizhu-\$(date +%F).json.tmp" "$DEST/rigongyizhu-\$(date +%F).json"
find "$DEST" -name 'rigongyizhu-*.json' -mtime "+\$KEEP" -delete
BACKUP
chmod 0755 /usr/local/bin/rigongyizhu-backup.sh
cat > /etc/systemd/system/rigongyizhu-backup.service <<UNIT
[Unit]
Description=rigongyizhu daily data backup

[Service]
Type=oneshot
ExecStart=/usr/local/bin/rigongyizhu-backup.sh
UNIT
cat > /etc/systemd/system/rigongyizhu-backup.timer <<UNIT
[Unit]
Description=run rigongyizhu backup daily

[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now rigongyizhu-backup.timer >/dev/null

# 4) 健康检查
sleep 1
if command -v curl >/dev/null 2>&1; then
  for i in 1 2 3 4 5; do
    if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
      log "部署完成：服务 $SERVICE 已启动，健康检查通过"
      log "  访问地址  http://服务器IP:$PORT"
      log "  数据文件  $DATA_PATH"
      log "  每日备份  $BACKUP_DIR（定时器 rigongyizhu-backup.timer，保留 $BACKUP_KEEP_DAYS 天）"
      log "  自动验收  bash deploy/verify.sh http://127.0.0.1:$PORT $DATA_PATH"
      log "  常用命令  systemctl status $SERVICE | journalctl -u $SERVICE -f"
      exit 0
    fi
    sleep 2
  done
  die "健康检查未通过，请查看日志：journalctl -u $SERVICE -n 50"
fi
log "部署完成：服务 $SERVICE 已启动（未装 curl，跳过健康检查）"
