'use strict';
/**
 * assessment-manage.js — 비밀번호 관리자 모드 (assessment.html?manage=1&admin=1 · &u=<이메일>)
 * ?manage=1 일 때만 window.Auth · window.CloudForms 를 바꿔 끼웁니다. 서버: db/assessment_manage.sql
 * 비밀번호는 서버에서만 확인하며, 여기에는 세션 토큰(2시간, 이 탭에만)만 둡니다.
 */
(function () {
  var qs = new URLSearchParams(location.search);
  if (qs.get('manage') !== '1') return;

  var ADMIN = 'bangdw@gmail.com';
  var target = (qs.get('u') || '').trim();
  var base = window.CloudForms;
  var URL_ = 'https://zbpeyklwpotjyveipzxd.supabase.co/rest/v1/rpc/';
  var KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpicGV5a2x3cG90anl2ZWlwenhkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE1MTYxMDcsImV4cCI6MjA5NzA5MjEwN30.6JgoQ6rPRnmrbBTG68A-Y9HDQk40mnwubhXVnkZvHrQ';
  var TK = 'asm_manage_token';
  var KINDS = ['competency_assessment', 'competency_profile', 'privacy_consent', 'competency_broadcast'];
  var authCb = null;

  function token() { try { return sessionStorage.getItem(TK) || ''; } catch (e) { return ''; } }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* 열람한 직원의 기록이 이 PC 에 남지 않도록, 관리자 모드에서 새로 생긴 캐시만 삭제 */
  var had = [];
  try { had = Object.keys(localStorage); } catch (e) {}
  function purgeCache() {
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf('asea_assess_') === 0 && k.indexOf('@') > 0 && had.indexOf(k) < 0) localStorage.removeItem(k);
      });
    } catch (e) {}
  }
  window.addEventListener('pagehide', purgeCache);

  function rpc(fn, body) {
    return fetch(URL_ + fn, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY }, body: JSON.stringify(body) })
      .then(function (r) {
        return r.text().then(function (t) {
          var j = t ? JSON.parse(t) : null;
          if (r.ok) return j;
          var msg = (j && j.message) || ('HTTP ' + r.status);
          if (msg === 'AUTH_REQUIRED') { try { sessionStorage.removeItem(TK); } catch (e) {} location.reload(); }
          throw new Error(msg);
        });
      });
  }
  function rows(p) {
    return p.then(function (r) { return { ok: true, rows: r || [] }; })
      .catch(function (e) { return { ok: false, err: e.message, rows: [] }; });
  }

  window.CloudForms = {
    ready: function () { return true; },
    list: function (kind) {
      if (KINDS.indexOf(kind) < 0) return base && base.list ? base.list(kind) : Promise.resolve({ ok: false, rows: [] });
      return rows(rpc('asm_admin_list', { p_token: token(), p_kind: kind }));
    },
    enrollment: function () { return rows(rpc('asm_admin_enrollment', { p_token: token() })); },
    save: function (kind, ref, name, status, data) {
      return rpc('asm_admin_save', { p_token: token(), p_kind: String(kind), p_ref: String(ref), p_name: name || '', p_status: status || 'submitted', p_data: data || {} })
        .then(function () { return { ok: true }; })
        .catch(function (e) { return { ok: false, err: e.message === 'READ_ONLY' ? '이 항목은 읽기 전용입니다' : e.message }; });
    },
    auditLog: function () { return Promise.resolve({ ok: true }); }
  };

  function showLogin() {
    if (document.getElementById('asm-mg-login')) return;
    var d = document.createElement('div');
    d.id = 'asm-mg-login';
    d.setAttribute('style', 'position:fixed;inset:0;z-index:99999;background:#eef1f5;display:flex;align-items:center;justify-content:center;padding:16px');
    d.innerHTML = '<form style="background:#fff;border:1px solid #d9dee6;border-radius:6px;padding:28px;width:100%;max-width:340px">' +
      '<h2 style="font-size:17px;margin:0 0 14px">자가진단 관리자</h2>' +
      '<input type="password" autocomplete="current-password" placeholder="관리자 비밀번호" aria-label="관리자 비밀번호" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #d9dee6;border-radius:6px;font-size:14px">' +
      '<button type="submit" style="margin-top:10px;width:100%;padding:10px;border:0;border-radius:6px;background:#1A73E8;color:#fff;font-weight:600;cursor:pointer">들어가기</button>' +
      '<p role="alert" style="margin:10px 0 0;font-size:13px;color:#dc2626;min-height:18px"></p></form>';
    document.body.appendChild(d);
    var f = d.querySelector('form'), input = d.querySelector('input'), err = d.querySelector('p');
    input.focus();
    f.addEventListener('submit', function (e) {
      e.preventDefault(); err.textContent = '';
      rpc('asm_admin_login', { p_pw: input.value }).then(function (r) {
        if (r && r.ok) { sessionStorage.setItem(TK, r.token); location.reload(); return; }
        err.textContent = r && r.error === 'LOCKED' ? '여러 번 틀려 15분 동안 잠겼습니다.' : r && r.error === 'NOT_SET' ? '비밀번호가 아직 등록되지 않았습니다.' : '비밀번호가 맞지 않습니다.';
        input.select();
      }).catch(function (x) { err.textContent = '접속 오류: ' + x.message; });
    });
  }

  /* 상단 관리 바: 직원 선택(그 직원의 작성 화면 열기) */
  function showBar() {
    var bar = document.createElement('div');
    bar.setAttribute('style', 'display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 16px;background:#ffedd5;border-bottom:1px solid #ea580c;font-size:13px');
    bar.innerHTML = '<b>관리자 모드</b><a href="assessment.html?manage=1&amp;admin=1">전체 현황</a>' +
      '<select aria-label="직원 선택" style="padding:5px;border-radius:6px;max-width:100%"><option value="">직원 기록 열어 수정…</option></select>' +
      '<span>' + (target ? '수정 중: <b>' + esc(target) + '</b> — 저장하면 이 직원의 기록이 바뀝니다' : '') + '</span>';
    var anchor = document.querySelector('.asm-main');
    anchor.parentNode.insertBefore(bar, anchor);
    var sel = bar.querySelector('select');
    /* 동의하지 않은 사람의 화면은 열 수 없음(대신 동의하게 되는 것을 막음) */
    Promise.all([window.CloudForms.list('privacy_consent'), window.CloudForms.list('competency_profile')]).then(function (r) {
      var prof = {};
      r[1].rows.forEach(function (x) { prof[x.ref] = x.data || {}; });
      r[0].rows.map(function (x) { var p = prof[x.ref] || x.data || {}; return { email: x.ref, label: [p.dept, p.name, x.ref].filter(Boolean).join(' · ') }; })
        .sort(function (a, b) { return a.label.localeCompare(b.label, 'ko'); })
        .forEach(function (o) { var el = document.createElement('option'); el.value = o.email; el.textContent = o.label; sel.appendChild(el); });
    });
    sel.addEventListener('change', function () { if (sel.value) location.href = 'assessment.html?manage=1&u=' + encodeURIComponent(sel.value); });
  }

  window.Auth = {
    renderButton: function () {},
    logout: function () {
      rpc('asm_admin_logout', { p_token: token() }).catch(function () {}).then(function () {
        try { sessionStorage.removeItem(TK); } catch (e) {}
        purgeCache(); location.reload();
      });
    },
    getProfile: function () { return null; },
    isLoggedIn: function () { return !!token(); },
    onAuthChange: function (cb) { authCb = cb; },
    tryRestoreSession: function () {
      if (!authCb) return;
      if (!token()) { authCb(false, null); showLogin(); return; }
      var prev = null;
      try { prev = localStorage.getItem('asea_user_email'); } catch (e) {}
      var email = target || ADMIN;
      authCb(true, { email: email, name: target ? target : '관리자', picture: '' });
      /* 이 브라우저의 로그인 신원 표시는 원래대로 */
      try { if (prev === null) localStorage.removeItem('asea_user_email'); else localStorage.setItem('asea_user_email', prev); } catch (e) {}
      showBar();
    }
  };
})();
