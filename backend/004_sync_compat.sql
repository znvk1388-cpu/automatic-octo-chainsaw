-- 日拱一卒 · 云同步兼容入口
-- ---------------------------------------------------------------------------
-- 背景：早期前端在 rigong_sync_pull / rigong_sync_push 上报 PGRST202（函数不存在）
--      时会自动回退到 *_compat_* 名字。这里保留一层同名转发，避免旧客户端失效。
-- 本次实测：主路径直接可用，兼容层只是保险，未被触发。
-- 执行方式：同 001，一条语句一次。
-- ---------------------------------------------------------------------------


-- [1] 兼容拉取
CREATE OR REPLACE FUNCTION public.rigong_sync_compat_pull() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public
AS $fn$ SELECT public.rigong_sync_pull() $fn$;


-- [2] 兼容推送
CREATE OR REPLACE FUNCTION public.rigong_sync_compat_push(p_revision bigint, p_payload jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog, public
AS $fn$ SELECT public.rigong_sync_push(p_revision, p_payload) $fn$;


-- [3] 收回默认执行权
REVOKE ALL ON FUNCTION public.rigong_sync_compat_pull(),
               public.rigong_sync_compat_push(bigint, jsonb)
  FROM PUBLIC, anon;


-- [4] 只授权给登录用户
GRANT EXECUTE ON FUNCTION public.rigong_sync_compat_pull(),
                         public.rigong_sync_compat_push(bigint, jsonb)
  TO authenticated;


-- [5] 刷新 PostgREST schema 缓存
NOTIFY pgrst, 'reload schema';
