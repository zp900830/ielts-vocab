-- 2026-11-30 · 免费版 Supabase 项目「防暂停」心跳表
--
-- 背景：Free 计划项目连续约 7 天数据库活动不足会被自动暂停；暂停后项目主机名直接
-- NXDOMAIN，站点的登录 / 进度云同步 / 云端语音全部失效。2026-11-30 真实发生过一次，
-- 前端表现为「登录失败：Failed to fetch」，与账号密码无关。
--
-- 本文件创建：
--   1) public.keepalive     单行心跳表（次数 + 时间），不含任何用户数据
--   2) public.keepalive_ping()  SECURITY DEFINER 函数，匿名可调，只更新那一行
-- GitHub Actions（.github/workflows/supabase-keepalive.yml）每天调一次，
-- 产生一次真实的写查询，让项目保持「活跃」。
--
-- 用法：Supabase 控制台 → 项目 nhqevdkjqzgnyjbijwso → SQL EDITOR → 粘贴 → RUN。
-- 可重复执行（IF NOT EXISTS / OR REPLACE / DROP POLICY IF EXISTS）。
--
-- 安全边界：这张表**不开放写入**，写入口只有下面这个零参数函数，任何人最多把计数 +1。

-- ============ 1. 心跳表 ============
create table if not exists public.keepalive (
  id         smallint    primary key,
  pinged_at  timestamptz not null default now(),
  pings      bigint      not null default 0
);

insert into public.keepalive (id) values (1)
on conflict (id) do nothing;

comment on table public.keepalive is
  '免费版项目防暂停心跳：只有一行(id=1)，pings 为累计次数，无用户数据。';

-- ============ 2. 只读 + RLS ============
alter table public.keepalive enable row level security;

revoke all on table public.keepalive from anon, authenticated;
grant select on table public.keepalive to anon, authenticated;

drop policy if exists "keepalive public read" on public.keepalive;
create policy "keepalive public read" on public.keepalive
  for select to anon, authenticated
  using (true);

-- ============ 3. 写入口：零参数 SECURITY DEFINER 函数 ============
create or replace function public.keepalive_ping()
returns bigint
language sql
security definer
set search_path = public
as $$
  update public.keepalive
     set pinged_at = now(),
         pings     = pings + 1
   where id = 1
  returning pings;
$$;

revoke all on function public.keepalive_ping() from public;
grant execute on function public.keepalive_ping() to anon, authenticated;

-- ============ 4. 核对（应看到 1 行、pings 为数字） ============
select id, pings, pinged_at from public.keepalive;
