-- ============================================================================
-- 직무역량 자가진단 「비밀번호 관리자 링크」 (assessment.html?manage=1&admin=1)
--  * Google 로그인 없이 관리자 비밀번호로 조회·수정합니다.
--  * 비밀번호는 이 파일에 적지 않습니다(저장소 공개). 설치 후 SQL 편집기에서 직접 등록하십시오.
--      update asm.secret set pw_hash = extensions.crypt('<비밀번호>', extensions.gen_salt('bf', 10)), fail = 0, locked_until = null where id = 1;
--      delete from asm.sessions;
--  * 동의 기록·인원 변동 기준값은 읽기 전용이며 삭제 기능은 없습니다. 모든 저장은 이전 값과 함께 asm.history 에 남습니다.
--  * 링크를 끄려면: update asm.secret set pw_hash = null; delete from asm.sessions;
-- ============================================================================
begin;
create schema if not exists asm;
revoke all on schema asm from public, anon, authenticated;

create table if not exists asm.secret (
  id int primary key default 1 check (id = 1),
  pw_hash text, fail int not null default 0, locked_until timestamptz
);
insert into asm.secret(id) values (1) on conflict do nothing;
create table if not exists asm.sessions (token_hash text primary key, expires_at timestamptz not null);
create table if not exists asm.history (
  id bigserial primary key, at timestamptz not null default now(), action text not null,
  kind text not null default '', ref text not null default '', old jsonb, new jsonb
);

create or replace function asm.sess(p_token text) returns void
language plpgsql security definer set search_path = asm, extensions, public as $$
begin
  if not exists (select 1 from asm.sessions where token_hash = encode(digest(coalesce(p_token,''),'sha256'),'hex') and expires_at > now()) then
    raise exception 'AUTH_REQUIRED';
  end if;
end $$;

create or replace function public.asm_admin_login(p_pw text) returns jsonb
language plpgsql security definer set search_path = asm, extensions, public as $$
declare v asm.secret; t text;
begin
  select * into v from asm.secret where id = 1 for update;
  if v.pw_hash is null then return jsonb_build_object('ok', false, 'error', 'NOT_SET'); end if;
  if v.locked_until is not null and v.locked_until > now() then return jsonb_build_object('ok', false, 'error', 'LOCKED'); end if;
  if crypt(coalesce(p_pw,''), v.pw_hash) <> v.pw_hash then
    update asm.secret set fail = case when fail + 1 >= 5 then 0 else fail + 1 end,
      locked_until = case when fail + 1 >= 5 then now() + interval '15 minutes' end where id = 1;
    insert into asm.history(action) values ('login_fail');
    return jsonb_build_object('ok', false, 'error', 'BAD_PASSWORD');
  end if;
  update asm.secret set fail = 0, locked_until = null where id = 1;
  delete from asm.sessions where expires_at < now();
  t := encode(gen_random_bytes(24),'hex');
  insert into asm.sessions values (encode(digest(t,'sha256'),'hex'), now() + interval '2 hours');
  insert into asm.history(action) values ('login');
  return jsonb_build_object('ok', true, 'token', t);
end $$;

create or replace function public.asm_admin_logout(p_token text) returns void
language sql security definer set search_path = asm, extensions, public as $$
  delete from asm.sessions where token_hash = encode(digest(coalesce(p_token,''),'sha256'),'hex');
$$;

create or replace function public.asm_admin_list(p_token text, p_kind text) returns jsonb
language plpgsql security definer set search_path = asm, extensions, public as $$
begin
  perform asm.sess(p_token);
  if p_kind not in ('competency_assessment','competency_profile','privacy_consent','competency_broadcast') then raise exception 'BAD_KIND'; end if;
  return coalesce((select jsonb_agg(to_jsonb(s) order by s.updated_at desc) from public.app_submissions s where s.kind = p_kind), '[]'::jsonb);
end $$;

create or replace function public.asm_admin_enrollment(p_token text) returns jsonb
language plpgsql security definer set search_path = asm, extensions, public as $$
begin
  perform asm.sess(p_token);
  return coalesce((select jsonb_agg(jsonb_build_object('year', year, 'email', email, 'data', data)) from public.competency_enrollment), '[]'::jsonb);
end $$;

create or replace function public.asm_admin_save(p_token text, p_kind text, p_ref text, p_name text, p_status text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = asm, extensions, public as $$
declare v_old jsonb; v_status text := coalesce(p_status, 'submitted');
begin
  perform asm.sess(p_token);
  if p_kind not in ('competency_assessment','competency_profile','competency_broadcast') then raise exception 'READ_ONLY'; end if;
  if coalesce(p_ref,'') = '' or p_data is null then raise exception 'BAD_INPUT'; end if;
  select to_jsonb(s) into v_old from public.app_submissions s where s.kind = p_kind and s.ref = p_ref for update;
  if v_old is null and p_kind <> 'competency_broadcast' then raise exception 'NO_RECORD'; end if;  -- 본인이 만든 기록만 수정
  if v_old->>'status' = 'submitted' and v_status = 'draft' then v_status := 'submitted'; end if;  -- 제출 상태 유지
  if v_old is not null and v_old->'data' = p_data and v_old->>'status' = v_status then return jsonb_build_object('ok', true); end if;
  insert into public.app_submissions(kind, ref, name, status, data, updated_at)
    values (p_kind, p_ref, coalesce(p_name,''), v_status, p_data, now())
    on conflict (kind, ref) do update set name = excluded.name, status = excluded.status, data = excluded.data, updated_at = now();
  insert into asm.history(action, kind, ref, old, new) values ('save', p_kind, p_ref, v_old, p_data);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function asm.sess(text) from public, anon, authenticated;
grant execute on function public.asm_admin_login(text), public.asm_admin_logout(text), public.asm_admin_list(text,text),
  public.asm_admin_enrollment(text), public.asm_admin_save(text,text,text,text,text,jsonb) to anon, authenticated;
commit;
