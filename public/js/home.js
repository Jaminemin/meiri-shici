// 사용자 대시보드, 15주 과정, 내 작문
import { hasHub, renderHub } from './hub.js';
import { esc, get, post, fmtDate, ago, toast, curCourse } from './core.js';
import { feedbackHtml } from './fb.js';
import { coverHtml } from './cover.js';

// 과목 카드 그림: 첫 대문(판다 화면)과 같은 이모지
const COURSE_ICON = { shortform: '🎬', job: '💼', media: '📺', travel: '✈️', hsk: '📘', emcee: '🎤' };

export const TRACKS = {
  listen: { name: '듣기 수업', tab: 'listen', icon: '🎧', desc: '음성을 듣고 같은 주차 예문 4개 중 맞는 중국어 문장을 고릅니다. 귀로 익힙니다.' },
  writing: { name: '쓰기 수업', tab: 'writing', icon: '✍️', desc: '뜻을 보고 맞는 중국어 문장을 고르고, 직접 쓴 문장을 AI 선생님께 첨삭받습니다.' },
  speak: { name: '말하기 수업', tab: 'speak', icon: '🗣️', desc: '뜻을 보고 문장을 떠올려, 섞인 단어 카드를 순서대로 맞힙니다.' },
};

export function weekCards(weeks, currentGid, { link = true, tab = '' } = {}) {
  return `<div class="week-grid">${weeks
    .map(
      (w) => `<${link ? `a href="#/week/${w.gid}${tab ? `/${tab}` : ''}"` : 'div'} class="week-card ${w.done ? 'done' : ''} ${w.gid === currentGid ? 'current' : ''}">
      ${w.format === 'class' ? coverHtml(w, { small: true }) : ''}<div class="wn">${w.week}주차</div><div class="wt">${esc(w.title)}</div><div class="wz zh">${esc(w.titleZh)}</div>
      ${w.format === 'class'
        ? `<div class="steps3" title="단어 · 퀴즈 · 과제"><span class="${w.words >= (w.wordTotal || 15) ? 'on' : ''}"></span><span class="${w.quiz !== null && w.quiz >= 8 ? 'on' : ''}"></span><span class="${w.writing ? 'on' : ''}"></span></div>
      <div class="muted" style="font-size:12px;margin-top:6px">단어 ${w.words}/${w.wordTotal || 15} · 퀴즈 ${w.quiz ?? '–'}/10 · 과제 ${w.writing ? '✓' : '–'}</div>`
        : `<div class="steps3" title="단어 · 퀴즈 · 작문"><span class="${w.words >= 15 ? 'on' : ''}"></span><span class="${w.quiz !== null && w.quiz >= 8 ? 'on' : ''}"></span><span class="${w.writing ? 'on' : ''}"></span></div>
      <div class="muted" style="font-size:12px;margin-top:6px">단어 ${w.words}/15 · 퀴즈 ${w.quiz ?? '–'}/10 · 작문 ${w.writing ? '✓' : '–'}</div>`}
    </${link ? 'a' : 'div'}>`,
    )
    .join('')}</div>`;
}

export function weekList(weeks, currentGid) {
  const group = (w) => {
    const open = w.gid === currentGid;
    const subs = w.format === 'class' ? [
      ['class', '수업 안내', ''],
      ['words', '단어', `${w.words}/${w.wordTotal || 15}`],
      ['pattern', '문장', ''],
      ['quiz', '퀴즈', `${w.quiz ?? '–'}/10`],
      ['writing', '과제', w.writing ? '제출' : '–'],
    ] : [
      ['words', '단어', `${w.words}/15`],
      ['pattern', '문형·예문', ''],
      ['listen', '듣기', ''],
      ['speak', '말하기', ''],
      ['quiz', '퀴즈', `${w.quiz ?? '–'}/10`],
      ['writing', '작문', w.writing ? '완료' : '–'],
    ];
    if (w.mockName && w.format !== 'class') subs.push(['mock', w.mockName, '']);
    return `<div class="wl-group ${open ? 'open' : ''}" data-gid="${w.gid}">
      <button type="button" class="wl-item ${w.done ? 'done' : ''} ${open ? 'current' : ''}" data-gid="${w.gid}" aria-expanded="${open}">
        <span class="wl-num">${w.week}</span>
        <span class="wl-txt"><b>${esc(w.title)}</b> <small class="zh">${esc(w.titleZh)}</small></span>
      </button>
      <div class="wl-subs"><div class="wl-subs-in">
        ${subs.map(([t, label, val]) => `<a class="wl-sub" href="#/week/${w.gid}/${t}"><span class="wl-sub-name"><i class="wl-dot" aria-hidden="true"></i>${label}</span><small>${val}</small></a>`).join('')}
      </div></div>
    </div>`;
  };
  return `<div class="wl">
    <aside class="wl-side">
      <label class="wl-search"><span aria-hidden="true">⌕</span><input type="search" class="wl-q" placeholder="주차 검색" aria-label="주차 검색"></label>
      <div class="wl-label">주차 목록</div>
      <nav class="wl-list" aria-label="주차 목차">${weeks.map(group).join('')}</nav>
      <div class="wl-foot"><span>완료 ${weeks.filter((w) => w.done).length} / ${weeks.length}주</span><div class="progress"><div style="width:${(weeks.filter((w) => w.done).length / weeks.length) * 100}%"></div></div></div>
    </aside>
  </div>`;
}

// 목차 항목을 누르면 그 주차 아래에 단어·퀴즈·작문이 펼쳐지고 오른쪽 상세가 바뀐다.
// 왼쪽 목록 너비를 위쪽 메뉴의 📖(15주 과정) 이모지 앞까지 맞춘다
let fitBound = false;
export function fitWeekSide() {} // 목록 너비는 CSS(--wl-w)로 고정
export function bindWeekList(root, weeks, currentGid) {
  fitWeekSide();
  document.fonts?.ready?.then(fitWeekSide);
  if (!fitBound) { fitBound = true; window.addEventListener('resize', fitWeekSide); }
  root.querySelectorAll('.wl-item').forEach((btn) =>
    btn.addEventListener('click', () => {
      // 다른 주차를 누르면 그 주차 화면(수업 안내 · 주차 일러스트)으로 바로 넘어간다
      // (이미 그 주차 화면이면 아래 메뉴만 접고 편다)
      const gid = Number(btn.dataset.gid);
      if (!new RegExp(`^#/week/${gid}(/|$)`).test(location.hash)) { location.hash = `#/week/${gid}`; return; }
      root.querySelectorAll('.wl-group').forEach((g) => {
        const on = g === btn.closest('.wl-group') && !g.classList.contains('open');
        g.classList.toggle('open', on);
        g.querySelector('.wl-item').setAttribute('aria-expanded', String(on));
      });
      root.querySelectorAll('.wl-item').forEach((b) => b.classList.toggle('current', b === btn));
    }),
  );
  const q = root.querySelector('.wl-q');
  q?.addEventListener('input', () => {
    const k = q.value.trim();
    root.querySelectorAll('.wl-group').forEach((g) => {
      const w = weeks.find((x) => x.gid === Number(g.dataset.gid));
      g.hidden = !!k && !(String(w.week).includes(k) || w.title.includes(k) || w.titleZh.includes(k));
    });
  });
}

export function heatmap(days) {
  const set = new Set(days || []);
  const cells = [];
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  for (let i = 27; i >= 0; i--) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - i);
    const k = d.toISOString().slice(0, 10);
    cells.push(`<i class="${set.has(k) ? 'on' : ''}" title="${k}${set.has(k) ? ' 학습함' : ''}"></i>`);
  }
  return `<div class="heat">${cells.join('')}</div><div class="row between muted" style="font-size:11px;margin-top:4px"><span>4주 전</span><span>오늘</span></div>`;
}

// 출석 완료 도장: 판다 이모지 + 已打卡 + 날짜 (사선으로 찍힘)
function attendStamp() {
  const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '.');
  return `<div class="attend-stamp" aria-label="출석 완료 도장"><span class="emo" aria-hidden="true">✅</span><div><div class="w zh">已打卡</div><div class="d">출석 완료 · ${today}</div></div></div>`;
}

export function calendar(days, attended = false) {
  const set = new Set(days || []);
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const y = kst.getUTCFullYear();
  const m = kst.getUTCMonth();
  const today = kst.toISOString().slice(0, 10);
  const first = new Date(Date.UTC(y, m, 1));
  const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < first.getUTCDay(); i++) cells.push('<span></span>');
  for (let day = 1; day <= count; day++) {
    const k = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const canAttend = false;
    const cls = [set.has(k) ? 'on' : '', k === today ? 'today' : '', canAttend ? 'can' : ''].join(' ');
    const hint = canAttend ? ' role="button" tabindex="0" aria-label="오늘 출석체크"' : '';
    cells.push(`<span class="${cls}"${hint} title="${k}${set.has(k) ? ' · 출석' : canAttend ? ' · 눌러서 출석체크' : ''}">${day}${set.has(k) ? '<i>✓</i>' : ''}</span>`);
  }
  const week = ['일', '월', '화', '수', '목', '금', '토'].map((w) => `<span class="dow">${w}</span>`).join('');
  const done = [...set].filter((k) => k.startsWith(`${y}-${String(m + 1).padStart(2, '0')}`)).length;
  const hint = attended ? '' : '<p class="muted cal-hint" style="font-size:13px;margin:0 0 10px">📲 오프라인 수업 시간에 교실 화면의 QR 코드를 휴대폰 카메라로 스캔하면 출석이 기록돼요.</p>';
  return `${hint}<div class="row between" style="margin-bottom:8px"><b>${y}년 ${m + 1}월</b><span class="muted" style="font-size:13px">이번 달 출석 ${done}일</span></div>
    <div class="cal">${week}${cells.join('')}</div>`;
}

export async function renderTrack(app, key) {
  const t = TRACKS[key];
  if (!t) {
    app.innerHTML = '<div class="page"><div class="empty">없는 수업입니다. <a href="#/home">처음으로</a></div></div>';
    return;
  }
  const d = await get(`/api/dashboard?course=${encodeURIComponent(curCourse())}`);
  app.innerHTML = `<div class="page">
    <div class="page-head"><div><a href="#/home" class="muted" style="text-decoration:none">← 홈</a><h1 style="margin-top:6px">${t.icon} ${t.name}</h1><p>${t.desc}</p></div></div>
    <div class="card"><div class="card-head"><h2>15주 중 고르기</h2><span class="muted" style="font-size:13px">주차를 누르면 ${t.name} 화면으로 이동합니다</span></div>${weekCards(d.weeks, d.current.gid, { tab: t.tab })}</div>
  </div>`;
}

// 과목(여행·HSK·사회자) 고르기 카드
export function coursePicker(courses, current) {
  return `<div class="section-title">과목 고르기</div>
    <div class="grid3 course-pick">${courses
      .map((c) => `<a class="card course-card ${c.key === current ? 'on' : ''} ${c.ready ? '' : 'soon'}" href="#/home/${c.key}"><span class="course-icon" aria-hidden="true">${COURSE_ICON[c.key] || ''}</span><span class="course-level">${esc(c.level)}</span><h3>${esc(c.name)}</h3><span class="muted" style="font-size:13px">${c.ready ? `${c.weeks}주 과정${c.cats ? ` · 카테고리 ${c.cats.length}개` : ''}` : '준비 중'}</span></a>`)
      .join('')}</div>`;
}

export async function renderHome(app, ctx = {}) {
  const course = ctx.course || curCourse();
  app.innerHTML = '<div class="page"><div class="empty">불러오는 중…</div></div>';
  const d = await get(`/api/dashboard${course ? `?course=${encodeURIComponent(course)}` : ''}`);
  const cls = d.course?.format === 'class';
  if (!d.notReady && hasHub(d.course)) return renderHub(app, d.course, { weeks: d.weeks, picker: coursePicker(d.courses, d.course.key), signedIn: true, current: d.current });
  if (d.notReady) {
    app.innerHTML = `<div class="page">${coursePicker(d.courses, d.course.key)}
      <div class="card" style="text-align:center;padding:40px 20px"><div class="soon-ic" aria-hidden="true">${COURSE_ICON[d.course.key] || '🛠️'}</div><h2>${esc(d.course.name)} · 준비 중</h2>${d.course.desc ? `<p>${esc(d.course.desc)}</p>` : ''}<p class="muted">이 과목의 자료를 만들고 있어요. 준비되면 여기에서 바로 시작할 수 있습니다.</p></div></div>`;
    return;
  }
  const s = d.summary;
  app.innerHTML = `
  <div class="page">
    <div class="page-head"><div><h1>${esc(d.user.name)}님, 加油！</h1><p>${s.attendedToday ? '오늘 출석했어요. 잘하고 있어요!' : '오늘 아직 출석 전이에요. 수업 시간에 교실 QR을 스캔해 출석해 주세요.'}</p></div>
      <a class="btn big continue-btn" href="#/week/${d.current.gid}">${d.current.week}주차 · ${esc(d.current.title)} 이어 하기 →</a></div>
    <div class="attend-row">
      <div class="card"><h3>출석 달력</h3>${calendar(s.attendDays, s.attendedToday)}</div>
    </div>
    <div class="home-weeks">${weekList(d.weeks, d.current.gid)}</div>
    <div class="stats">
      <div class="stat"><div class="label">완료한 주차</div><div class="value">${s.doneWeeks}<small class="muted" style="font-size:16px"> / ${s.totalWeeks}</small></div><div class="progress" style="margin-top:6px"><div style="width:${(s.doneWeeks / s.totalWeeks) * 100}%"></div></div></div>
      ${cls
        ? `<div class="stat"><div class="label">외운 단어 · 퀴즈 평균</div><div class="value">${s.wordsLearned}<small class="muted" style="font-size:16px"> / ${s.totalWords}</small></div><div class="sub">퀴즈 평균 ${s.quizAvg ?? '–'}점</div></div>`
        : `<div class="stat"><div class="label">외운 단어</div><div class="value">${s.wordsLearned}<small class="muted" style="font-size:16px"> / ${s.totalWords}</small></div><div class="progress" style="margin-top:6px"><div style="width:${(s.wordsLearned / s.totalWords) * 100}%"></div></div></div>`}
      <div class="stat"><div class="label">연속 학습일</div><div class="value">${s.streak}<small class="muted" style="font-size:16px">일</small></div><div class="sub">지금까지 ${s.totalDays}일 공부</div></div>
      ${cls
        ? `<div class="stat"><div class="label">과제 제출</div><div class="value">${s.tasksDone}<small class="muted" style="font-size:16px"> / ${s.totalWeeks}</small></div><div class="sub">AI 첨삭 ${s.writings}회</div></div>`
        : `<div class="stat"><div class="label">퀴즈 평균 · 작문</div><div class="value">${s.quizAvg ?? '–'}<small class="muted" style="font-size:16px">점</small></div><div class="sub">AI 첨삭 ${s.writings}회</div></div>`}
    </div>
    ${cls && d.dueSoon?.length ? `<div class="notice info due-alert">📅 마감이 다가오는 과제: ${d.dueSoon.map((x) => `<a href="#/week/${x.gid}/writing">${x.week}주차 ${esc(x.title)}</a> <small>(${new Date(x.dueAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })})</small>`).join(' · ')}</div>` : ''}
    ${cls ? `<div class="quick-links"><a class="card quick" href="#/lab"><span>✨</span><b>AI 실습</b><small class="muted">AI 댓글 연습 · 유행어 해독기 · 회화</small></a><a class="card quick" href="#/project"><span>👥</span><b>팀 프로젝트</b><small class="muted">개인 대본 · 팀 영상</small></a><a class="card quick" href="#/grades"><span>📊</span><b>내 성적</b><small class="muted">평가 결과 · 의견</small></a></div>` : ''}
    ${cls ? `<div class="card course-banner"><div><div class="ai-label">지금 듣는 과정</div><h3 style="margin:4px 0 2px">🎬 ${esc(d.course.name)}${d.level ? ` <span class="badge accent">${esc(d.level)}</span>` : ''}</h3><div class="zh muted">${esc(d.course.nameZh || '')}</div></div><a class="btn" href="#/course">과정 소개·평가 보기 →</a></div>` : ''}
    <div class="home-lower"${cls ? ' hidden' : ''}>
      <div class="home-track">
        <div class="section-title">듣기/쓰기/말하기 수업 복습하기</div>
        <div class="grid3">
          ${Object.entries(TRACKS)
            .map(([k, t]) => `<a class="card track-card" href="#/track/${k}"><div class="track-icon">${t.icon}</div><h3>${t.name}</h3><p class="muted" style="font-size:14px">${t.desc}</p><span class="track-go">15주 보기 →</span></a>`)
            .join('')}
        </div>
      </div>
    </div>
    <div class="card"><div class="card-head"><h3>${cls ? '최근 과제' : '최근 작문'}</h3><a href="#/writings">전체 보기 →</a></div>
      ${d.recentWritings.map((w) => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)"><span><span class="badge">${w.week}주차</span> <span class="zh">${esc(w.preview)}</span></span><span><b>${w.score ?? '–'}</b>점 <small class="muted">${ago(w.created_at)}</small></span></div>`).join('') || '<div class="empty" style="padding:16px">아직 작문이 없어요. 주차마다 작문 미션이 있어요.</div>'}
    </div>
  </div>`;
  const wl = app.querySelector('.wl');
  if (wl) bindWeekList(wl, d.weeks, d.current.gid);
}

export async function renderCourse(app) {
  app.innerHTML = '<div class="page"><div class="empty">불러오는 중…</div></div>';
  const ck = curCourse();
  if (ck !== 'shortform') {
    const dd = await get(`/api/dashboard?course=${encodeURIComponent(ck)}`);
    // 취업·미디어 중국어도 숏폼 중국어처럼 15주 주차 카드(주차별 일러스트)로 보여 준다
    if (!dd.notReady && dd.course?.format === 'class') {
      app.innerHTML = `<div class="page course-page">
        <div class="page-head"><div>
          <div class="ai-label">15주 과정</div>
          <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 14px;margin-top:2px"><h1 style="margin:0">${esc(dd.course.name)}</h1><span class="zh" style="font-size:20px;color:var(--accent)">${esc(dd.course.nameZh || '')}</span></div>
          ${dd.course.desc ? `<p>${esc(dd.course.desc)}</p>` : ''}
        </div></div>
        ${weekCards(dd.weeks, dd.current.gid)}
      </div>`;
      return;
    }
    if (!dd.notReady && hasHub(dd.course)) return renderHub(app, dd.course, { weeks: dd.weeks, picker: coursePicker(dd.courses, dd.course.key), signedIn: true, current: dd.current });
  }
  const [d, ci] = await Promise.all([get('/api/dashboard?course=shortform'), get('/api/course-info')]);
  if (d.course?.format !== 'class') {
    app.innerHTML = `<div class="page"><div class="page-head"><div><h1>수업</h1></div></div>${weekCards(d.weeks, d.current.gid)}</div>`;
    return;
  }
  const I = ci.info;
  const total = I.grading.reduce((a, [, v]) => a + v, 0);
  app.innerHTML = `<div class="page course-page">
    <div class="page-head"><div>
      <div class="ai-label">15주 과정 소개</div>
      <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 14px;margin-top:2px"><h1 style="margin:0">${esc(I.name)}</h1><span class="zh" style="font-size:20px;color:var(--accent)">${esc(I.nameZh)}</span></div>
    </div></div>
    <div class="card"><div class="ai-label">교과목 개요 및 주차별 수업 4단계</div><p style="line-height:1.8;margin:6px 0 0">${esc(I.summary)}</p>
      <div class="stage-legend">${I.stages.map((st) => `<div class="stage-chip"><span class="stage-no">${st.no}</span><div><b>${esc(st.name)}</b> <span class="muted">${esc(st.weeks)}</span><div class="muted" style="font-size:12.5px">${esc(st.desc)}</div></div></div>`).join('')}</div></div>

    ${weekCards(d.weeks, d.current.gid)}

    <div class="card"><div class="ai-label">교육 목표 — 15주를 마치면</div><ol class="cw-goals">${I.goals.map((g) => `<li>${esc(g)}</li>`).join('')}</ol></div>

    <div class="grid2 course-two">
      <div class="card"><div class="ai-label">초급·중급 혼합 수업</div><p class="muted" style="font-size:14px">${esc(I.mixed.note)}</p>
        <div class="grid2"><div><span class="badge">초급</span><ul class="cw-list">${I.mixed.basic.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div><span class="badge accent">중급</span><ul class="cw-list">${I.mixed.inter.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div></div>
      <div class="card"><div class="ai-label">교수·학습 방법</div><ul class="cw-list">${I.methods.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    </div>

    <div class="card"><div class="ai-label">일반적인 영상 중국어와 무엇이 다른가</div>
      <div class="table-wrap" style="margin-top:8px"><table class="list"><thead><tr><th>구분</th><th>일반적인 영상 중국어</th><th>이 수업</th></tr></thead><tbody>${I.compare.map(([a, b, c]) => `<tr><td><b>${esc(a)}</b></td><td class="muted">${esc(b)}</td><td>${esc(c)}</td></tr>`).join('')}</tbody></table></div></div>

    <div class="grid2 course-two">
      <div class="card"><div class="ai-label">성적 구성 (${total}점)</div>${I.grading.map(([k, v]) => `<div class="grade-row"><span>${esc(k)}</span><b>${v}점</b><div class="progress"><div style="width:${v}%"></div></div></div>`).join('')}</div>
      <div class="card"><div class="ai-label">숏폼 제작 프로젝트 루브릭 (100점)</div>${I.rubric.map(([k, v]) => `<div class="grade-row"><span>${esc(k)}</span><b>${v}</b><div class="progress"><div style="width:${v * 4}%"></div></div></div>`).join('')}<p class="muted" style="font-size:13px;margin:8px 0 0">${esc(I.rubricNote)}</p></div>
    </div>

    <div class="card"><div class="ai-label">영상 자료와 저작권</div><ol class="cw-goals">${I.copyright.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>
  </div>`;
}

export async function renderMyWritings(app) {
  const d = await get('/api/writings');
  app.innerHTML = `<div class="page"><div class="page-head"><div><h1>내 작문</h1><p>AI 선생님의 첨삭 기록입니다. 🔊를 누르면 고친 문장을 들을 수 있어요.</p></div></div>
    ${d.writings.map((w) => feedbackHtml(w)).join('') || '<div class="empty">아직 작문이 없습니다. <a href="#/home">학습하러 가기</a></div>'}</div>`;
}

export { fmtDate };
