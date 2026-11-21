# 日拱一卒 · 部署指南（客户版）

本应用是一个**零第三方依赖**的单进程 Node 服务：页面 + 搭子信箱合成一个服务，
数据落在一个 JSON 文件里。部署只关心四件事：**Node 22+（或 Docker）、一个端口、
一个可写的数据目录、（可选）域名与 HTTPS**。

> 重要认知：打卡记录本身保存在**每个用户自己的浏览器**（IndexedDB，不上服务器）。
> 服务器上只有「搭子房间」的数据（`data.json`：昵称、习惯名、当天完成与连续天数，
> 90 天无更新自动清理）。所以服务器备份量极小，且天然不接触用户的私密记录。

## 0. 准备清单

| 项 | 要求 |
| --- | --- |
| 服务器 | 1 核 1G 起；Ubuntu 22+/Debian 12/其它主流发行版，或任意能跑 Docker 的机器 |
| 运行时 | Node.js 22+ **或** Docker（二选一即可） |
| 域名 | 可选；要用 HTTPS / 微信内访问就必须有已备案域名 |
| 端口 | 默认 3000，可用 `PORT` 环境变量修改 |

## 1. 方式 A：宝塔面板（图形界面，适合新手）

1. 宝塔「网站 → Node 项目 → 添加 Node 项目」，项目目录选本应用目录，启动文件 `server.js`，端口 `3000`；
2. 项目环境加两个环境变量：`NODE_ENV=production`、`DATA_PATH=/www/rigongyizhu-data/data.json`（目录需存在且该项目用户可写）；
3. 宝塔「网站 → 反向代理」把域名代理到 `127.0.0.1:3000`，申请 Let's Encrypt 证书并开启强制 HTTPS；
4. 验证：浏览器打开域名应看到「日拱一卒」首页；`curl http://127.0.0.1:3000/api/health` 返回 `{"ok":true,...}`。

## 2. 方式 B：一键脚本 + systemd（推荐 Linux 服务器）

```bash
# 在应用目录内（含 deploy/install.sh），root 或 sudo：
PORT=3000 DATA_PATH=/var/lib/rigongyizhu/data.json bash deploy/install.sh
```

脚本会：检查 Node 22+ → 创建系统用户 `rigongyizhu` → 安装文件到 `/opt/rigongyizhu` →
注册并启动 systemd 服务（自动重启、只允许写数据目录）→ 健康检查。

常用命令：

```bash
systemctl status rigongyizhu      # 状态
journalctl -u rigongyizhu -f      # 日志
systemctl restart rigongyizhu     # 重启
```

## 3. 方式 C：Docker / Docker Compose

```bash
docker compose up -d --build
# 数据持久化在宿主机 ./data/data.json
curl http://127.0.0.1:3000/api/health
```

镜像内置健康检查（`/api/health`），以非 root 用户运行。

## 4. 域名 + HTTPS + 反向代理

nginx 参考片段：

```nginx
server {
  listen 443 ssl;
  server_name checkin.example.com;    # 换成你的域名
  # ssl_certificate / ssl_certificate_key 按宝塔或 certbot 生成路径填写
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
}
```

**限流来源（重要）**：服务默认只信任连接来源做限流，忽略客户端自己填写的
`X-Forwarded-For`。部署在反向代理后，请把实际代理网段填入环境变量，例如：

```
TRUSTED_PROXIES=127.0.0.1,::1          # 本机 nginx
TRUSTED_PROXIES=172.16.0.0/12          # Docker 默认网桥
```

不要照抄示例，填真实可信的代理范围，也不要信任所有来源。多层代理会从连接来源
向转发链回溯到第一个非可信地址。

## 5. 数据与备份

- 打卡数据：在**用户浏览器**里（IndexedDB）。用户换设备/清浏览器数据前应使用
  应用内「连接与备份 → 导出备份」。服务器不保存、也无法恢复这些数据——如实告知客户。
- 服务器数据：仅 `DATA_PATH` 指向的 `data.json`（搭子房间，文件权限 0600）。
  备份 = 拷贝这一个文件。
- **方式 B 安装脚本会自动注册每日备份定时器**（03:30 执行，保留 14 天；
  `systemctl list-timers | grep rigongyizhu-backup` 可确认）。手动备份或 cron 方式：

```bash
cp /var/lib/rigongyizhu/data.json /var/backups/rigongyizhu-$(date +%F).json
```

- **自动验收**：部署完成后运行
  `bash deploy/verify.sh https://你的域名 /var/lib/rigongyizhu/data.json`，
  逐项检查健康检查 / 首页 / 数据文件防下载 / 文件权限 / 备份定时器，全部 ✓ 即达到验收基线。
- 恢复：停止服务 → 覆盖 `data.json` → 启动服务。

## 6. 升级

1. 备份 `data.json`；
2. 用新版应用文件覆盖安装目录（或 `git pull` / 新镜像 `docker compose up -d --build`）；
3. `systemctl restart rigongyizhu`（Docker 自动重启）；
4. 打开首页确认右下角版本反馈中的构建号已更新。

升级不会迁移、清空或替换用户的浏览器数据。

## 7. 安全建议

- 防火墙只放行 80/443（和你的 SSH 端口）；3000 只监听本机（`proxy_pass 127.0.0.1`）；
- 服务器保持自动安全更新；有条件开启快照/每日备份；
- 服务已内置：限流（90 次/分钟/IP）、数据文件 0600 权限、静态文件白名单（`data.json`
  与 `package.json` 不会被对外提供）、CSP/安全响应头。

## 8. 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| 启动失败 `storage-unavailable` | `DATA_PATH` 目录不存在或不可写：创建目录并赋权给运行用户 |
| 端口被占用 | 换 `PORT` 环境变量，或停掉占用进程 |
| `Node.js 需要 22 或更新版本` | 安装新版 Node（`apt`/`nvm`/NodeSource） |
| 反代后所有人共享限流 | 未配置 `TRUSTED_PROXIES`，见第 4 节 |
| 微信内打不开 | 域名未备案或未启用 HTTPS；备案域名 + HTTPS 后再试 |
