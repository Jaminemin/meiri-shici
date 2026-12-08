// 대문 페이지(처음 화면). 로그인한 사용자는 바로 대시보드로 보낸다.
import { state, esc, GOOGLE_G } from './core.js';

// 대문에서 입장하는 과목 세 개 (준비 중인 과목은 ready=false)
const LEVELS = [
  { key: 'shortform', name: '숏폼 중국어', zh: '短视频汉语', level: '초급~중급', icon: '🎬', blurb: '크리에이터처럼 말하는 중국어', ready: true },
  { key: 'job', name: '취업 중국어', zh: '求职汉语', level: '중급', icon: '💼', blurb: 'HSK · 스피킹 · 면접 · 비즈니스 · 사회자', ready: true },
  { key: 'media', name: '미디어 중국어', zh: '影视新闻汉语', level: '중급~고급', icon: '📺', blurb: '광고 · 뉴스 · 영화 · 드라마 · 예능', ready: true },
];

// 대문 배경 (파일, PC 위치, 모바일 위치) — 세 과목을 담은 일곱 장을 번갈아 보여 준다
const SLIDES = [
  ['main-1.jpg', '50% 40%', '50%'],
  ['main-2.jpg', '36% 40%', '41%'],
  ['main-3.jpg', '0% 40%', '7%'],
  ['main-4.jpg', '84% 40%', '71%'],
  ['main-5.jpg', '22% 40%', '33%'],
  ['main-6.jpg', '90% 40%', '84%'],
  ['main-7.jpg', '70% 40%', '62%'],
];

// browse: 로그인한 사용자가 집 아이콘으로 대문을 다시 볼 때 (대시보드로 튕기지 않는다)
export async function renderLanding(app, { browse = false } = {}) {
  const me = state.me;
  const u = me.user;
  // 이미 로그인한 사용자는 대문을 건너뛰고 대시보드로
  if (u && !browse) {
    location.hash = u.status !== 'approved' ? '#/pending' : '#/home';
    return;
  }
  const signedIn = Boolean(u);
  document.body.classList.add('on-landing');
  // 로그인 전에는 과목 버튼을 누르면 어느 과목이든 1주차 맛보기(학습 목표 화면)로 바로 들어간다
  const levelHref = (c) => (signedIn ? `#/home/${c.key}` : `#/preview/${c.key}/1`);
  app.innerHTML = `
  <section class="gate-full">
    <div class="gate-slides" aria-hidden="true">
      ${SLIDES.map((sl, k) => `<div class="gate-slide${k ? '' : ' on'}" style="background-image:url('/img/${sl[0]}');--pos:${sl[1]};--mpos:${sl[2]}"></div>`).join('')}
    </div>
    <div class="gate-full-in">
      <span class="gate-photo-tag">3과목 · 각 15주 과정</span>
      <h1 class="gate-photo-title">중국어 수업</h1>
      <p class="gate-photo-zh zh">现代汉语学习</p>
      <p class="gate-full-hook">목표에 맞는 과목을 골라 입장하세요.</p>
      <div class="gate-full-cards gate-enter">
        ${LEVELS.map((c, i) => `<a class="gate-glass gate-course${c.ready ? '' : ' soon'}" href="${levelHref(c)}" style="--i:${i}"><span class="level-icon" aria-hidden="true">${c.icon}</span><span><small>${esc(c.level)}${c.ready ? '' : ' · 준비 중'}</small><b>${esc(c.name)}</b><span class="gc-zh zh">${esc(c.zh)}</span><em>${esc(c.blurb)}</em></span><span class="gc-go" aria-hidden="true">${c.ready ? '입장 →' : '미리 보기 →'}</span></a>`).join('')}
      </div>
      <a class="gate-common" href="#/common">📱 중국 방문 필수 앱 보기 →</a>
      ${signedIn ? '<a class="btn primary" href="#/home" style="margin-top:14px">내 학습으로 돌아가기</a>' : '<p class="gate-full-note">처음 가입하면 관리자가 승인한 뒤부터 학습할 수 있습니다.</p>'}
      <a class="gate-photo-univ" href="https://www.hufs.ac.kr" target="_blank" rel="noopener noreferrer" aria-label="한국외국어대학교 홈페이지로 이동"><img src="/img/hufs-logo.png" alt="한국외국어대학교" /></a>
      <div class="gate-foot"><p>제작 한국외국어대학교 한중문화학과 박사과정 민지수</p><p><a href="#/privacy">개인정보처리방침</a> • <a href="#/guide">사용법과 흐름도</a></p><p><a href="mailto:minjeesoo@hufs.ac.kr">📫 minjeesoo@hufs.ac.kr</a></p></div>
    </div>
    ${signedIn ? '' : `<div class="gate-auth">${state.me?.googleReady ? `<a class="gate-auth-btn primary" href="/auth/google">${GOOGLE_G}<span>로그인</span></a>` : `<span class="gate-auth-btn primary" aria-disabled="true" style="opacity:.7">${GOOGLE_G}<span>로그인 준비 중</span></span>`}<a class="gate-auth-btn" href="#/preview">로그인 없이 둘러보기</a></div>`}
    <div class="gate-dots" aria-hidden="true">${SLIDES.map((_, k) => `<i${k ? '' : ' class="on"'}></i>`).join('')}</div>
  </section>`;
  // 두 장의 배경을 번갈아 보여 준다 (움직임 줄이기 설정이면 멈춤)
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) {
    let i = 0;
    const tick = () => {
      const slides = app.querySelectorAll('.gate-slide');
      if (!slides.length || !document.body.contains(slides[0])) return clearInterval(t);
      i = (i + 1) % slides.length;
      slides.forEach((el, k) => el.classList.toggle('on', k === i));
      app.querySelectorAll('.gate-dots i').forEach((el, k) => el.classList.toggle('on', k === i));
    };
    const t = setInterval(tick, 4000);
  }
}

export function renderPending(app) {
  const u = state.me.user;
  const msg = {
    pending: ['가입 신청이 접수되었습니다', '관리자가 승인하면 바로 학습을 시작할 수 있습니다. 승인 후 이 화면을 새로 고치거나 다시 로그인해 주세요.'],
    rejected: ['가입이 승인되지 않았습니다', '자세한 내용은 관리자에게 문의해 주세요.'],
    suspended: ['이용이 잠시 정지된 계정입니다', '관리자에게 문의해 주세요.'],
  }[u?.status] || ['로그인이 필요합니다', ''];
  app.innerHTML = `<div class="page" style="max-width:560px;text-align:center;padding-top:60px">
    <div class="seal" style="margin-bottom:18px">${u?.status === 'pending' ? '等待' : '通知'}</div>
    <h1>${msg[0]}</h1>
    <p class="muted">${msg[1]}</p>
    ${u ? `<p style="margin-top:18px"><span class="badge">${esc(u.email)}</span></p>` : ''}
    <div class="row" style="justify-content:center;margin-top:20px"><button class="btn primary" onclick="location.reload()">새로 고침</button><a class="btn" href="#/">처음으로</a></div>
  </div>`;
}
