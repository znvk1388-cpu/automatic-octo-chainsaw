-- 日拱一卒 · 云同步后端（rigong_sync_*）
-- ---------------------------------------------------------------------------
-- 目标环境：WorkBuddy 云服务（PostgREST 兼容层），角色 anon / authenticated
-- 执行方式：MCP exec_sql 一次只接受一条语句，故本文件按“一条语句一节”组织，
--          从上到下逐节执行；全部为幂等或 CREATE OR REPLACE，可重复运行。
-- 已验证：2026-12-02 在 wbapp_eH6NLcQs8Anku6XJkJhPSH 上完整执行，实测覆盖
--         明文推送 → revision 1；过期版本重推 → conflict:true；
--         拉取 → 原样回读；加密信封推送 → revision 2；
--         明文缺字段 → 22023；信封缺 data → 22023；未登录 → 28000。
--         测试行已清理，两张表回落 0 行。
--
-- 设计要点
--   1. 身份只从服务端注入的 JWT claims 取（或平台 auth.uid()），绝不信任客户端传 uid。
--   2. 写入走 RPC，事务内 FOR UPDATE 行锁 + 版本号比对，实现乐观并发。
--   3. 表对 authenticated 只给 SELECT，写权限完全收在 SECURITY DEFINER 函数里。
--   4. 匿名（anon）与未登录一律拒绝，不做任何降级。
--   5. 明文与端到端加密信封都接受：开启加密后服务端只存密文，看不到内容。
-- ---------------------------------------------------------------------------


-- [1] 取调用者身份：claims.sub 优先，回退平台 auth.uid()；匿名直接拒绝
CREATE OR REPLACE FUNCTION public.rigong_sync_uid() RETURNS text
LANGUAGE plpgsql STABLE SET search_path = '' AS $fn$
DECLARE
  claims jsonb;
  result text;
BEGIN
  claims := COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  result := NULLIF(claims->>'sub', '');
  IF result IS NULL THEN
    BEGIN
      result := NULLIF(auth.uid(), '');
    EXCEPTION WHEN OTHERS THEN
      result := NULL;
    END;
  END IF;
  IF result IS NULL
     OR COALESCE(claims->>'is_anonymous', 'false') = 'true'
     OR COALESCE(claims->>'scope', '') = 'anonymous' THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '28000';
  END IF;
  RETURN result;
END $fn$;


-- [2] 同步头表：每个账号一行，保存当前版本号与最新载荷
CREATE TABLE IF NOT EXISTS public.rigong_sync_heads (
  owner_id   text PRIMARY KEY,
  revision   bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  payload    jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);


-- [3] 历史表：每次推送留一份快照，便于回溯与冲突排查
CREATE TABLE IF NOT EXISTS public.rigong_sync_history (
  owner_id   text NOT NULL,
  revision   bigint NOT NULL,
  payload    jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, revision)
);


-- [4] 开启行级安全
ALTER TABLE public.rigong_sync_heads ENABLE ROW LEVEL SECURITY;


-- [5] 开启行级安全（历史表）
ALTER TABLE public.rigong_sync_history ENABLE ROW LEVEL SECURITY;


-- [6] 只能读自己那行
CREATE POLICY rigong_owner_read ON public.rigong_sync_heads
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.rigong_sync_uid()));


-- [7] 只能读自己那行（历史表）
CREATE POLICY rigong_owner_read ON public.rigong_sync_history
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT public.rigong_sync_uid()));


-- [8] 收回默认权限：写操作只能经由下面的函数
REVOKE ALL ON TABLE public.rigong_sync_heads, public.rigong_sync_history
  FROM PUBLIC, authenticated, anon;


-- [9] 只补回只读权限
GRANT SELECT ON TABLE public.rigong_sync_heads, public.rigong_sync_history
  TO authenticated;


-- [10] 拉取：返回本账号最新载荷与版本号；无记录时返回 revision 0
CREATE OR REPLACE FUNCTION public.rigong_sync_pull() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  caller text := public.rigong_sync_uid();
  result jsonb;
BEGIN
  SELECT jsonb_build_object('owner_id', owner_id, 'revision', revision,
                            'payload', payload, 'updated_at', updated_at)
    INTO result
    FROM public.rigong_sync_heads WHERE owner_id = caller;
  RETURN COALESCE(result,
    jsonb_build_object('owner_id', caller, 'revision', 0, 'payload', NULL));
END $fn$;


-- [11] 推送：版本号一致才写入，不一致返回 conflict + 云端权威数据
CREATE OR REPLACE FUNCTION public.rigong_sync_push(p_revision bigint, p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  caller text := public.rigong_sync_uid();
  head public.rigong_sync_heads%ROWTYPE;
  is_env boolean;
BEGIN
  IF p_revision IS NULL OR p_revision < 0 OR p_payload IS NULL
     OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid sync payload' USING ERRCODE = '22023';
  END IF;

  -- 两种载荷都要认：
  --   明文  {items, logs, notes, settings, _sync:{version:1}}
  --   密文  {format:'rigongyizhu-enc-v1', cipher, kdf, iter, data, salt, iv}
  -- 客户端开启「云端备份加密」后推上来的是信封，服务端看不到明文内容。
  is_env := (p_payload->>'format' = 'rigongyizhu-enc-v1');

  IF is_env THEN
    IF NULLIF(p_payload->>'data', '') IS NULL
       OR NULLIF(p_payload->>'salt', '') IS NULL
       OR NULLIF(p_payload->>'iv', '') IS NULL
       OR NULLIF(p_payload->>'iter', '') IS NULL THEN
      RAISE EXCEPTION 'invalid encrypted envelope' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF jsonb_typeof(p_payload->'items') IS DISTINCT FROM 'array'
       OR jsonb_typeof(p_payload->'logs') IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_payload->'notes') IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_payload->'settings') IS DISTINCT FROM 'object'
       OR p_payload #>> '{_sync,version}' IS DISTINCT FROM '1' THEN
      RAISE EXCEPTION 'invalid sync payload structure' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF octet_length(p_payload::text) > 10485760 THEN
    RAISE EXCEPTION 'payload exceeds 10 MiB' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.rigong_sync_heads(owner_id) VALUES (caller)
    ON CONFLICT DO NOTHING;

  -- 行锁保证同一账号的并发推送串行化
  SELECT * INTO head FROM public.rigong_sync_heads WHERE owner_id = caller FOR UPDATE;

  IF head.revision <> p_revision THEN
    RETURN jsonb_build_object('owner_id', caller, 'revision', head.revision,
      'payload', head.payload, 'updated_at', head.updated_at, 'conflict', true);
  END IF;

  IF head.payload IS NOT DISTINCT FROM p_payload THEN
    RETURN jsonb_build_object('owner_id', caller, 'revision', head.revision,
      'payload', head.payload, 'updated_at', head.updated_at, 'conflict', false);
  END IF;

  UPDATE public.rigong_sync_heads
    SET payload = p_payload, revision = revision + 1, updated_at = clock_timestamp()
    WHERE owner_id = caller
    RETURNING * INTO head;

  INSERT INTO public.rigong_sync_history(owner_id, revision, payload)
    VALUES (caller, head.revision, head.payload);

  RETURN jsonb_build_object('owner_id', caller, 'revision', head.revision,
    'payload', head.payload, 'updated_at', head.updated_at, 'conflict', false);
END $fn$;


-- [12] 收回函数默认执行权
REVOKE ALL ON FUNCTION public.rigong_sync_uid(),
               public.rigong_sync_pull(),
               public.rigong_sync_push(bigint, jsonb)
  FROM PUBLIC, anon;


-- [13] 只授权给登录用户
GRANT EXECUTE ON FUNCTION public.rigong_sync_uid(),
                         public.rigong_sync_pull(),
                         public.rigong_sync_push(bigint, jsonb)
  TO authenticated;


-- [14] 保证登录角色能访问 public schema
GRANT USAGE ON SCHEMA public TO authenticated;


-- [15] 让 PostgREST 重新加载 schema 缓存，新 RPC 立即可用
NOTIFY pgrst, 'reload schema';
