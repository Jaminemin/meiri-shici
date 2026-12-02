// 과목 허브: 자료를 준비 중인 과목을 카테고리 메뉴(상단)로 미리 보여 준다.
import { esc } from './core.js';
import { railHtml, pagerHtml, mountRail } from './rail.js';

// 과목별 카테고리 (내용은 구성 예정안이며, 자료가 만들어지면 실제 주차로 바뀐다)
export const HUBS = {
  job: [
    { key: 'hsk', icon: '📘', label: 'HSK', zh: 'HSK 汉语水平考试', blurb: '급수별 어휘와 문형, 듣기·독해·쓰기 대비', topics: ['급수별 필수 어휘와 문형', '듣기·독해 유형 익히기', '쓰기(작문) 연습', '모의고사로 실력 확인'] },
    { key: 'speaking', icon: '🎙️', label: '스피킹', zh: '口语表达', blurb: '발음과 성조를 바로잡고 자연스럽게 말하기', topics: ['발음·성조 교정', '상황별 말하기 연습', '주제 발표와 즉답 훈련', '말하기 시험(HSKK) 대비'] },
    { key: 'interview', icon: '🧑‍💼', label: '면접 중국어', zh: '面试汉语', blurb: '자기소개와 예상 질문, 지원 동기 답변', topics: ['1분 자기소개', '지원 동기와 강점·약점', '예상 질문과 답변 틀', '모의 면접(AI 회화)'] },
    { key: 'business', icon: '🤝', label: '비즈니스 중국어', zh: '商务汉语', blurb: '이메일, 전화, 회의, 협상 표현', topics: ['비즈니스 이메일 쓰기', '전화 응대와 일정 조율', '회의 진행과 발언 표현', '협상과 거래 표현'] },
    { key: 'emcee', icon: '🎤', label: '사회자 중국어', zh: '主持人汉语', blurb: '행사 진행 멘트와 무대 표현', topics: ['오프닝·클로징 멘트', '연사·내빈 소개', '진행 멘트와 전환 표현', '행사 상황별 즉흥 대응'] },
  ],
  media: [
    { key: 'ad', icon: '📣', label: '광고 중국어', zh: '广告汉语', blurb: '광고 문구와 슬로건 속 표현 읽기', topics: ['광고 슬로건과 카피 표현', '제품 소개와 홍보 문구', '광고 속 유행어와 말놀이', '나만의 광고 문구 만들기'] },
    { key: 'news', icon: '📰', label: '뉴스 중국어', zh: '新闻汉语', blurb: '뉴스의 문어체와 시사 어휘 익히기', topics: ['뉴스 제목(헤드라인) 읽기', '시사·경제 핵심 어휘', '문어체 표현과 문형', '뉴스 요약하기'] },
    { key: 'movie', icon: '🎬', label: '영화 중국어', zh: '电影汉语', blurb: '영화·드라마 속 구어체와 일상 표현', topics: ['영화 속 일상 대화 표현', '감정과 관계를 나타내는 구어체', '명장면 표현 따라 말하기', '줄거리와 감상 말하기'] },
  ],
};

export function renderHub(app, course, { picker = '', back = '' } = {}) {
  const cats = HUBS[course.key];
  const items = cats.map((c) => ({ key: c.key, icon: c.icon, label: c.label, sub: '준비 중', real: true }));
  const panel = (c, i) => `<section class="rail-panel" data-panel="${c.key}" ${i ? 'hidden' : ''} role="tabpanel">
      <div class="card hub-card">
        <div class="hub-top"><span class="hub-ic" aria-hidden="true">${c.icon}</span>
          <div><div class="ai-label">${esc(course.name)} · 준비 중</div><h2>${esc(c.label)} <span class="zh hub-zh">${esc(c.zh)}</span></h2></div></div>
        <p>${esc(c.blurb)}</p>
        <div class="hub-sub">구성 예정</div>
        <ul class="hub-list">${c.topics.map((t, k) => `<li style="--n:${k}"><span>${k + 1}</span>${esc(t)}</li>`).join('')}</ul>
        <p class="muted hub-note">자료를 만들고 있어요. 준비되면 이 자리에서 바로 시작할 수 있습니다.</p>
      </div>
      ${pagerHtml(items, c.key)}
    </section>`;
  app.innerHTML = `<div class="page cw-page rail-page hub-page">
    ${picker}${back}
    <div class="page-head"><div><h1>${esc(course.name)} <span class="zh" style="color:var(--accent)">${esc(course.nameZh || '')}</span></h1><p>${esc(course.desc || '')}</p></div></div>
    <div class="rail-shell">
      ${railHtml({ title: course.name, sub: course.nameZh || '', items, active: items[0].key, track: false })}
      <div class="rail-body">${cats.map(panel).join('')}</div>
    </div>
  </div>`;
  mountRail(app.querySelector('.rail-page'), { keys: items, track: false });
}
