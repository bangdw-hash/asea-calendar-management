-- 직무역량 자기진단 「인원 변동 추이」 기준값 (기획처 재학생 인원 변동 현황)
-- 읽기: 본인(로그인 이메일) 또는 관리자만. 화면에서는 쓰기 불가 — 값은 SQL 편집기에서만 등록·수정한다.
-- data 형식: {"asOf":"2026-12-17","cls":[{"label","s1","grad","transfer","back","aug","s2","leave","cur"}]}
-- 실명·인원 값은 공개 저장소에 넣지 않는다.
create table if not exists public.competency_enrollment (
  year text not null,
  email text not null,
  name text not null default '',
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (year, email)
);
alter table public.competency_enrollment enable row level security;
revoke all on public.competency_enrollment from anon, authenticated;
grant select on public.competency_enrollment to authenticated;
drop policy if exists competency_enrollment_read on public.competency_enrollment;
create policy competency_enrollment_read on public.competency_enrollment
  for select to authenticated
  using (lower(auth.jwt() ->> 'email') in (lower(email), 'bangdw@gmail.com'));
