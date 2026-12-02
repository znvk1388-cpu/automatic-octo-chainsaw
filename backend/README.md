# backend · 云同步数据库

前端跨设备同步依赖这里的表与 RPC。**没有它们，应用里的「云同步」会直接报「云同步数据库尚未安装」。**

## 文件

| 文件 | 作用 |
|---|---|
| `001_cloud_sync.sql` | 同步头表、历史表、行级安全、`rigong_sync_pull` / `rigong_sync_push` |
| `002_rooms_v19.sql` | 房间与成员表 |
| `003_import_legacy_rooms.sql` | 旧房间数据导入 |
| `004_sync_compat.sql` | 旧客户端 `*_compat_*` 名字的转发层 |
| `部署说明.md` | 安装前置条件、验收清单、回滚方式 |

## 执行方式

MCP 的 SQL 执行工具**一次只接受一条语句**，所以每个文件按小节切开、从上到下逐节执行。
`001` 与 `004` 全部使用 `CREATE ... IF NOT EXISTS` / `CREATE OR REPLACE`，可重复运行。

## 当前状态（2026-12-02）

已在应用 `wbapp_eH6NLcQs8Anku6XJkJhPSH` 上完整执行，实测结果：

| 场景 | 结果 |
|---|---|
| 空载荷首次推送 | 返回 `revision 1`，`owner_id` 取自 JWT `sub` |
| 用过期 `revision 0` 再推 | 返回 `conflict: true`，并带回云端权威数据 |
| 拉取 | 读回同一份载荷与版本号 |
| 加密信封推送（`rigongyizhu-enc-v1`） | 接受，`revision 2` |
| 明文缺 `logs`/`notes` 等字段 | 被 `22023 invalid sync payload structure` 拒绝 |
| 信封缺 `data` | 被 `22023 invalid encrypted envelope` 拒绝 |
| 不带登录身份调用 | 数据库返回 `28000 unauthenticated` |
| 清空测试数据后复查 | `heads = 0`、`history = 0` |

## 两种载荷格式

客户端「云端备份加密」默认关闭时上传明文；开启后上传 `rigongyizhu-enc-v1` 信封
（PBKDF2-SHA256 21 万次迭代 + AES-GCM-256，口令只存本机 localStorage）。
`rigong_sync_push` 两者都接受，但校验不同：明文查结构完整性，信封查 `data`/`salt`/`iv`/`iter` 是否齐全。
**服务端在加密模式下只能看到密文**，换设备后需要在客户端输入口令才能解密。


原有 4 张旧表（`snapshots` / `media_files` / `rooms` / `room_members`）均为 0 行，本次未做数据迁移。

## 安全边界

- 写权限只存在于 `SECURITY DEFINER` 函数内，表本身对 `authenticated` 仅授予 `SELECT`。
- `anon` 与未登录调用一律抛 `28000`，不存在匿名读写的降级路径。
- 身份只取服务端注入的 JWT claims（回退平台 `auth.uid()`），客户端传入的 uid 不被采信。
