// 과목 허브: 카테고리가 있는 과목(취업·미디어)을 상단 카테고리 메뉴로 보여 주고,
// 카테고리마다 그 안의 주차 카드를 나열한다. 카테고리 정보는 서버(course.cats)에서 온다.
import { esc } from './core.js';
import { railHtml, pagerHtml, mountRail } from './rail.js';

export const hasHub = (course) => Array.isArray(course?.cats) && course.cats.length > 0;

// weeks: curriculumSummary 형식 [{ gid, week, title, titleZh, goal, cat, ... }]
// signedIn=false면 카테고리 첫 주차만 맛보기로 열고 나머지는 로그인 안내
export function renderHub(app, course, { weeks = [], picker = '', back = '', signedIn = false, current = null } = {}) {
  const cats = course.cats;
  const items = cats.map((c) => ({ key: c.key, icon: c.icon, label: c.label, sub: `${c.weeks[0]}~${c.weeks[c.weeks.length - 1]}주차`, real: true }));
  const startKey = (current && cats.find((c) => c.weeks.includes(current.week))?.key) || items[0].key;
  const card = (w, c, k) => {
    const open = signedIn || k === 0;
    const href = signedIn ? `#/week/${w.gid}` : `#/preview/${course.key}/${w.week}`;
    const inner = `<span class="hub-wk-no">${w.week}주차</span>
        <span class="hub-wk-tx"><b>${esc(w.title)}</b><span class="zh">${esc(w.titleZh || '')}</span><small class="muted">${esc(w.goal || '')}</small></span>
        <span class="hub-wk-go" aria-hidden="true">${open ? (signedIn ? (current?.gid === w.gid ? '이어 하기 →' : '학습하기 →') : '맛보기 →') : '🔒'}</span>`;
    return open
      ? `<li style="--n:${k}"><a class="hub-wk${current?.gid === w.gid ? ' now' : ''}" href="${href}">${inner}</a></li>`
      : `<li style="--n:${k}"><div class="hub-wk lock" title="로그인 후 이용할 수 있어요">${inner}</div></li>`;
  };
  const panel = (c, i) => {
    const list = c.weeks.map((n) => weeks.find((w) => w.week === n)).filter(Boolean);
    return `<section class="rail-panel" data-panel="${c.key}" ${c.key === startKey ? '' : 'hidden'} role="tabpanel">
      <div class="card hub-card">
        <div class="hub-top"><span class="hub-ic" aria-hidden="true">${c.icon}</span>
          <div><div class="ai-label">${esc(course.name)} · ${c.weeks[0]}~${c.weeks[c.weeks.length - 1]}주차</div><h2>${esc(c.label)} <span class="zh hub-zh">${esc(c.zh)}</span></h2></div></div>
        <p>${esc(c.blurb)}</p>
        <ul class="hub-weeks">${list.map((w, k) => card(w, c, k)).join('')}</ul>
        ${signedIn ? '' : '<p class="muted hub-note">로그인 없이 카테고리마다 첫 주차를 맛볼 수 있어요. 나머지 주차와 퀴즈·과제는 로그인 후에 이용할 수 있습니다.</p>'}
      </div>
      ${pagerHtml(items, c.key)}
    </section>`;
  };
  app.innerHTML = `<div class="page cw-page rail-page hub-page">
    ${picker}${back}
    <div class="page-head"><div><h1>${esc(course.name)} <span class="zh" style="color:var(--accent)">${esc(course.nameZh || '')}</span></h1><p>${esc(course.desc || '')}</p></div>
      ${signedIn && current ? `<a class="btn primary" href="#/week/${current.gid}">${current.week}주차 이어 하기 →</a>` : ''}</div>
    <div class="rail-shell">
      ${railHtml({ title: course.name, sub: course.nameZh || '', items, active: startKey, track: false })}
      <div class="rail-body">${cats.map(panel).join('')}</div>
    </div>
  </div>`;
  const root = app.querySelector('.rail-page');
  mountRail(root, { keys: [items.find((x) => x.key === startKey), ...items.filter((x) => x.key !== startKey)], track: false });
}
