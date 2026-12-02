// 每日十五词 서버. Railway에서 npm start로 실행한다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from './lib/config.js';
import { notifySignup, mailReady } from './lib/mail.js';
import { registerLms, loadCourseWeeks, getLevel, markSubmitted, weekGradeFor } from './lms.js';
import { registerAiLab } from './ailab.js';
import { registerAttendance } from './attendance.js';
import { HttpError, sendJson, redirect, readJsonBody, nowIso, clampStr } from './lib/util.js';
import { readSession, sessionCookie, clearCookie, tempCookie, parseCookies } from './lib/session.js';
import { authUrl, exchangeCode, fetchUserInfo } from './lib/google.js';
import { initDb, db, dbReady, log, getSetting, setSetting } from './lib/db.js';
import { checkQuota, correctWriting, checkSentence } from './lib/ai.js';
import { WEEKS, COURSES, courseOf, localWeek, weekData, curriculumSummary, WORDS_PER_WEEK, DEFAULT_COURSE, pickCourse, visibleCourses, isClassWeek, SHORTFORM_INFO, wordTotal } from './curriculum.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, '..', 'public');
const TOTAL_WEEKS = COURSES[DEFAULT_COURSE].weeks.length;
const PASS_QUIZ = 8; // 10문제 중 8개 이상이면 통과

// ---------------- 사용자 ----------------
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, email: u.email, name: u.name, picture: u.picture, role: u.role, status: u.status, createdAt: u.created_at, approvedAt: u.approved_at, lastActiveAt: u.last_active_at };
}

async function currentUser(req) {
  const s = readSession(req);
  if (!s?.uid || !dbReady()) return null;
  const [u] = await db()`SELECT * FROM users WHERE id = ${s.uid}`;
  return u || null;
}

async function requireUser(req, { approved = true } = {}) {
  const u = await currentUser(req);
  if (!u) throw new HttpError(401, '로그인이 필요합니다.', 'login');
  if (approved && u.status !== 'approved') throw new HttpError(403, u.status === 'pending' ? '관리자 승인을 기다리고 있습니다.' : '이용이 제한된 계정입니다. 관리자에게 문의하세요.', u.status);
  // 하루 한 번 정도만 마지막 활동 시각 갱신
  if (!u.last_active_at || Date.now() - new Date(u.last_active_at).getTime() > 5 * 60 * 1000) {
    await db()`UPDATE users SET last_active_at = now() WHERE id = ${u.id}`;
  }
  return u;
}

async function requireAdmin(req) {
  const u = await requireUser(req);
  if (u.role !== 'admin') throw new HttpError(403, '관리자만 볼 수 있습니다.', 'not_admin');
  return u;
}

// ---------------- 진도 계산 ----------------
function weekState(p, gid) {
  const total = wordTotal(gid ?? p?.week);
  const words = Math.min(total, p?.words_learned || 0);
  const quiz = p?.quiz_best ?? null;
  const writing = Boolean(p?.writing_done);
  // 숏폼 주차도 ① 단어 모두 외우기(숏폼 45개) ② 퀴즈 통과 ③ 과제 제출 — 셋 다 하면 완료
  const checked = words > 0;
  const steps = (words >= total ? 1 : 0) + (quiz !== null && quiz >= PASS_QUIZ ? 1 : 0) + (writing ? 1 : 0);
  return { words, wordTotal: total, quiz, quizCount: p?.quiz_count || 0, writing, checked, steps, totalSteps: 3, done: steps === 3, completedAt: p?.completed_at || null };
}

async function refreshCompletion(userId, week) {
  const [p] = await db()`SELECT * FROM progress WHERE user_id = ${userId} AND week = ${week}`;
  const st = weekState(p, week);
  if (st.done && !p.completed_at) {
    await db()`UPDATE progress SET completed_at = now() WHERE user_id = ${userId} AND week = ${week}`;
    await log(userId, '주차 완료', `${week}주차를 모두 마쳤습니다.`);
    return true;
  }
  return false;
}

async function touchProgress(userId, week, patch) {
  await db()`INSERT INTO progress (user_id, week) VALUES (${userId}, ${week}) ON CONFLICT DO NOTHING`;
  await patch();
  await db()`UPDATE progress SET updated_at = now() WHERE user_id = ${userId} AND week = ${week}`;
  const justDone = await refreshCompletion(userId, week);
  const [p] = await db()`SELECT * FROM progress WHERE user_id = ${userId} AND week = ${week}`;
  return { state: weekState(p, week), justDone };
}

function kstDate(d) {
  return new Date(new Date(d).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

async function streakOf(userId) {
  const rows = await db()`SELECT DISTINCT to_char(at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS d FROM activity WHERE user_id = ${userId} AND action IN ('단어 학습', '퀴즈', '작문 제출', '출석') ORDER BY d DESC LIMIT 400`;
  const days = new Set(rows.map((r) => r.d));
  let n = 0;
  const today = kstDate(Date.now());
  const cur = new Date(`${today}T00:00:00Z`);
  if (!days.has(today)) cur.setUTCDate(cur.getUTCDate() - 1); // 오늘 아직 안 했으면 어제부터
  while (days.has(cur.toISOString().slice(0, 10))) {
    n++;
    cur.setUTCDate(cur.getUTCDate() - 1);
  }
  return { streak: n, studiedToday: days.has(today), totalDays: days.size, days: [...days].slice(0, 120) };
}

// 주차 번호(gid)는 과정이 정한 번호(여행 1~15, HSK 101~115, 사회자 201~215)만 허용
function weekNo(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || !weekData(n)) throw new HttpError(404, '없는 주차입니다.', 'no_week');
  return n;
}
// 과정 정보 (준비 중인 과정은 ready=false)
function courseMeta(c) {
  return { key: c.key, name: c.name, nameZh: c.nameZh || '', level: c.level, blurb: c.blurb || '', desc: c.desc || '', cats: c.cats || null, labels: c.labels || null, ready: c.ready, format: c.format || 'words', weeks: c.weeks.length };
}
const courseList = () => visibleCourses().map(courseMeta);
// 작문·기록에 저장된 주차 번호를 화면용(과정 안의 주차 번호)으로 바꿔 준다
function withLocalWeek(rows) {
  return rows.map((r) => ({ ...r, course: courseOf(r.week)?.key || 'travel', gid: r.week, week: localWeek(r.week) }));
}

async function weekVideos(gid) {
  if (!dbReady()) return [];
  return db()`SELECT id, url, title, creator, note, transcript, permission FROM week_videos WHERE week = ${gid} ORDER BY id`;
}

// ---------------- 라우터 ----------------
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '/?$');
  routes.push({ method, re, keys, handler });
};

// 로그인
route('GET', '/auth/google', (req, res) => {
  if (!config.googleReady) throw new HttpError(503, '구글 로그인이 아직 설정되지 않았습니다.', 'google_not_ready');
  const state = crypto.randomBytes(16).toString('hex');
  redirect(res, authUrl(state), { 'Set-Cookie': tempCookie('ms_state', state) });
});

route('GET', '/auth/google/callback', async (req, res, { url }) => {
  const clear = tempCookie('ms_state', '', 0);
  if (url.searchParams.get('error')) return redirect(res, '/#/?login=cancel', { 'Set-Cookie': clear });
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== parseCookies(req).ms_state) return redirect(res, '/#/?login=fail', { 'Set-Cookie': clear });
  const t = await exchangeCode(code);
  const g = await fetchUserInfo(t.access_token);
  if (!g.email || g.email_verified === false) return redirect(res, '/#/?login=fail', { 'Set-Cookie': clear });
  const email = String(g.email).toLowerCase();
  const isAdmin = config.adminEmails.includes(email);
  let [u] = await db()`SELECT * FROM users WHERE google_sub = ${g.sub} OR email = ${email} LIMIT 1`;
  if (!u) {
    const mode = await getSetting('approval_mode', 'manual');
    const status = isAdmin || mode === 'auto' ? 'approved' : 'pending';
    [u] = await db()`INSERT INTO users (google_sub, email, name, picture, role, status, approved_at, last_login_at)
      VALUES (${g.sub}, ${email}, ${g.name || email}, ${g.picture || ''}, ${isAdmin ? 'admin' : 'student'}, ${status}, ${status === 'approved' ? new Date() : null}, now())
      RETURNING *`;
    await log(u.id, '회원 가입', `${u.name} (${email}) — ${status === 'approved' ? '자동 승인' : '승인 대기'}`);
    if (status === 'pending') notifySignup(u).catch((e) => console.error('[가입 알림 메일 실패]', e.message));
  } else {
    [u] = await db()`UPDATE users SET google_sub = ${g.sub}, name = ${g.name || u.name}, picture = ${g.picture || u.picture}, last_login_at = now(),
      role = ${isAdmin ? 'admin' : u.role}, status = ${isAdmin ? 'approved' : u.status}, approved_at = COALESCE(approved_at, ${isAdmin ? new Date() : null})
      WHERE id = ${u.id} RETURNING *`;
    await log(u.id, '로그인', '');
  }
  res.setHeader('Set-Cookie', [sessionCookie({ uid: u.id }), clear]);
  redirect(res, u.role === 'admin' ? '/#/admin' : '/#/home');
});

// 내 PC 시험용 로그인 (DEV_LOGIN=1일 때만. Railway에서는 켜지 말 것)
if (process.env.DEV_LOGIN === '1') {
  console.warn('[주의] DEV_LOGIN이 켜져 있습니다. 시험용으로만 쓰세요.');
  route('GET', '/auth/dev', async (req, res, { url }) => {
    const email = String(url.searchParams.get('email') || 'student@example.com').toLowerCase();
    const isAdmin = config.adminEmails.includes(email);
    let [u] = await db()`SELECT * FROM users WHERE email = ${email}`;
    if (!u) {
      const mode = await getSetting('approval_mode', 'manual');
      const status = isAdmin || mode === 'auto' ? 'approved' : 'pending';
      [u] = await db()`INSERT INTO users (google_sub, email, name, role, status, approved_at) VALUES (${'dev_' + email}, ${email}, ${url.searchParams.get('name') || email.split('@')[0]}, ${isAdmin ? 'admin' : 'student'}, ${status}, ${status === 'approved' ? new Date() : null}) RETURNING *`;
      await log(u.id, '회원 가입', `${u.name} (${email}) — ${status === 'approved' ? '자동 승인' : '승인 대기'}`);
    if (status === 'pending') notifySignup(u).catch((e) => console.error('[가입 알림 메일 실패]', e.message));
    }
    redirect(res, u.role === 'admin' ? '/#/admin' : '/#/home', { 'Set-Cookie': sessionCookie({ uid: u.id }) });
  });
}

route('POST', '/auth/logout', (req, res) => sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() }));

route('GET', '/api/me', async (req, res) => {
  const u = await currentUser(req).catch(() => null);
  sendJson(res, 200, { user: publicUser(u), googleReady: config.googleReady, dbReady: dbReady(), aiReady: config.aiReady, totalWeeks: TOTAL_WEEKS, passQuiz: PASS_QUIZ });
});

route('GET', '/api/curriculum', (req, res, { url }) => {
  const c = pickCourse(url.searchParams.get('course'));
  sendJson(res, 200, { course: courseMeta(c), weeks: curriculumSummary(c.key), courses: courseList() });
});
// 로그인 없이 보는 맛보기: 1주차의 단어·문형·예문만 제공(저장·퀴즈·작문은 로그인 후)
route('GET', '/api/preview', async (req, res, { url }) => {
  const c = pickCourse(url.searchParams.get('course'));
  if (!c.ready) return sendJson(res, 200, { notReady: true, course: courseMeta(c), courses: courseList() });
  // 카테고리가 있는 과목(취업·미디어)은 카테고리마다 첫 주차를 맛보기로 열어 둔다
  const want = Number(url.searchParams.get('week')) || 1;
  const open = c.cats ? c.cats.map((x) => x.weeks[0]) : [1];
  const w = weekData(c.offset + (open.includes(want) ? want : open[0]));
  if (c.format === 'class') return sendJson(res, 200, { course: courseMeta(c), week: w, info: SHORTFORM_INFO, videos: await weekVideos(w.gid), total: c.weeks.length, open });
  sendJson(res, 200, { course: courseMeta(c), week: { week: w.week, hsk: w.hsk, title: w.title, titleZh: w.titleZh, goal: w.goal, words: w.words, patterns: w.patterns, examples: w.examples, mission: w.mission }, total: c.weeks.length });
});

// ---------------- 학습자 ----------------
route('GET', '/api/dashboard', async (req, res, { url }) => {
  const u = await requireUser(req);
  const c = pickCourse(url.searchParams.get('course'));
  if (!c.ready) return sendJson(res, 200, { notReady: true, course: courseMeta(c), courses: courseList() });
  const rows = await db()`SELECT * FROM progress WHERE user_id = ${u.id}`;
  const byWeek = Object.fromEntries(rows.map((r) => [r.week, r]));
  const weeks = curriculumSummary(c.key)
    .filter((w) => w.published !== false || u.role === 'admin')
    .map((w) => ({ ...w, ...weekState(byWeek[w.gid], w.gid) }));
  const done = weeks.filter((w) => w.done).length;
  const current = weeks.find((w) => !w.done) || weeks[weeks.length - 1];
  const s = await streakOf(u.id);
  const attRows = await db()`SELECT to_char(s.held_on, 'YYYY-MM-DD') AS d, r.status FROM attendance_records r JOIN attendance_sessions s ON s.id = r.session_id WHERE r.user_id = ${u.id} ORDER BY s.held_on DESC LIMIT 200`;
  const att = attRows.find((r) => r.d === kstDate(Date.now()));
  const writings = await db()`SELECT id, week, score, created_at, left(content, 80) AS preview FROM writings WHERE user_id = ${u.id} AND week BETWEEN ${c.offset + 1} AND ${c.offset + c.weeks.length} ORDER BY created_at DESC LIMIT 5`;
  const today = weekData(current.gid);
  const dayIdx = Math.floor((Date.now() + 9 * 3600 * 1000) / 86400000);
  sendJson(res, 200, {
    user: publicUser(u),
    weeks,
    course: courseMeta(c),
    courses: courseList(),
    summary: {
      doneWeeks: done,
      attendedToday: Boolean(att),
      attendDays: attRows.map((r) => r.d),
      totalWeeks: weeks.length,
      wordsLearned: weeks.reduce((a, w) => a + w.words, 0),
      totalWords: weeks.reduce((a, w) => a + (w.wordTotal || WORDS_PER_WEEK), 0),
      quizAvg: (() => {
        const q = weeks.filter((w) => w.quiz !== null);
        return q.length ? Math.round((q.reduce((a, w) => a + w.quiz, 0) / q.length) * 10) / 10 : null;
      })(),
      writings: (await db()`SELECT count(*)::int AS n FROM writings WHERE user_id = ${u.id}`)[0].n,
      checkedWeeks: weeks.filter((w) => w.checked).length,
      tasksDone: weeks.filter((w) => w.writing).length,
      ...s,
    },
    current: { gid: current.gid, week: current.week, title: current.title },
    level: await getLevel(u.id),
    // 과제 알림: 마감이 안 지났고 아직 안 낸 주차 (가까운 순)
    dueSoon: weeks.filter((w) => w.dueAt && !w.writing && new Date(w.dueAt) > new Date()).sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt)).slice(0, 3).map((w) => ({ gid: w.gid, week: w.week, title: w.title, dueAt: w.dueAt })),
    todayWord: today.words.length ? today.words[dayIdx % today.words.length] : null,
    recentWritings: withLocalWeek(writings),
  });
});

route('GET', '/api/weeks/:n', async (req, res, { p }) => {
  const u = await requireUser(req);
  const n = weekNo(p.n);
  const wd = weekData(n);
  if (wd.published === false && u.role !== 'admin') throw new HttpError(403, '아직 공개되지 않은 주차입니다.', 'not_published');
  const [row] = await db()`SELECT * FROM progress WHERE user_id = ${u.id} AND week = ${n}`;
  const writings = await db()`SELECT id, content, feedback, score, created_at FROM writings WHERE user_id = ${u.id} AND week = ${n} ORDER BY created_at DESC LIMIT 10`;
  sendJson(res, 200, { week: weekData(n), state: weekState(row, n), writings: withLocalWeek(writings), total: courseOf(n).weeks.length, passQuiz: PASS_QUIZ, videos: isClassWeek(n) ? await weekVideos(n) : [], grade: isClassWeek(n) ? await weekGradeFor(u.id, n) : null, level: await getLevel(u.id) });
});

route('POST', '/api/weeks/:n/words', async (req, res, { p, body }) => {
  const u = await requireUser(req);
  const n = weekNo(p.n);
  const count = Math.max(0, Math.min(wordTotal(n), Math.round(Number(body.count) || 0)));
  const r = await touchProgress(u.id, n, () => db()`UPDATE progress SET words_learned = GREATEST(words_learned, ${count}) WHERE user_id = ${u.id} AND week = ${n}`);
  await log(u.id, '단어 학습', `${n}주차 단어 ${count}/${wordTotal(n)}`);
  sendJson(res, 200, r);
});

// 숏폼 주차: 수업 안내(목표·영상·지도안)를 보고 '확인'을 누르면 기록한다
route('POST', '/api/weeks/:n/check', async (req, res, { p }) => {
  const u = await requireUser(req);
  const n = weekNo(p.n);
  if (!isClassWeek(n)) throw new HttpError(400, '이 주차는 수업 확인 단계가 없습니다.', 'not_class');
  const r = await touchProgress(u.id, n, () => db()`UPDATE progress SET words_learned = GREATEST(words_learned, 1) WHERE user_id = ${u.id} AND week = ${n}`);
  await log(u.id, '수업 확인', `${localWeek(n)}주차 수업 안내 확인`);
  sendJson(res, 200, r);
});

route('POST', '/api/weeks/:n/quiz', async (req, res, { p, body }) => {
  const u = await requireUser(req);
  const n = weekNo(p.n);
  // 문제 수는 5~30개 중 학생이 고른다. 저장 점수는 항상 10점 만점으로 환산(통과 기준 8점 = 80%)
  const total = Math.max(5, Math.min(30, Math.round(Number(body.total) || 10)));
  const raw = Math.max(0, Math.min(total, Math.round(Number(body.score) || 0)));
  const score = Math.round((raw * 10) / total);
  const r = await touchProgress(u.id, n, () => db()`UPDATE progress SET quiz_best = GREATEST(COALESCE(quiz_best, 0), ${score}), quiz_count = quiz_count + 1 WHERE user_id = ${u.id} AND week = ${n}`);
  await log(u.id, '퀴즈', total === 10 ? `${n}주차 퀴즈 ${raw}/10` : `${n}주차 퀴즈 ${raw}/${total} (10점 환산 ${score})`);
  sendJson(res, 200, r);
});

route('POST', '/api/weeks/:n/writing', async (req, res, { p, body }) => {
  const u = await requireUser(req);
  const n = weekNo(p.n);
  const text = clampStr(body.content, 1500).trim();
  if (text.length < 4) throw new HttpError(400, '작문을 조금 더 써 주세요.', 'too_short');
  const quota = checkQuota(u.id);
  const week = weekData(n);
  let fb;
  try {
    fb = await correctWriting(week, text, await getLevel(u.id));
  } catch (e) {
    throw e;
  }
  const score = Math.max(0, Math.min(100, Math.round(Number(fb.score) || 0)));
  const [w] = await db()`INSERT INTO writings (user_id, week, content, feedback, score) VALUES (${u.id}, ${n}, ${text}, ${db().json(fb)}, ${score}) RETURNING id, content, feedback, score, created_at`;
  const r = await touchProgress(u.id, n, () => db()`UPDATE progress SET writing_done = true WHERE user_id = ${u.id} AND week = ${n}`);
  await markSubmitted(u.id, n);
  await log(u.id, '작문 제출', `${n}주차 작문 (AI 점수 ${score})`);
  sendJson(res, 200, { writing: w, ...r, quota });
});

route('POST', '/api/check-sentence', async (req, res, { body }) => {
  const u = await requireUser(req);
  const text = clampStr(body.content, 300).trim();
  if (text.length < 2) throw new HttpError(400, '확인할 문장을 입력해 주세요.', 'too_short');
  const quota = checkQuota(u.id);
  const result = await checkSentence(text);
  await log(u.id, '문장 확인', text.slice(0, 40));
  sendJson(res, 200, { result, quota });
});

route('GET', '/api/writings', async (req, res) => {
  const u = await requireUser(req);
  const rows = await db()`SELECT id, week, content, feedback, score, created_at FROM writings WHERE user_id = ${u.id} ORDER BY created_at DESC LIMIT 100`;
  sendJson(res, 200, { writings: withLocalWeek(rows) });
});

// ---------------- 관리자 ----------------
// 과정 소개 (로그인 없이도 볼 수 있음)
route('GET', '/api/course-info', async (req, res) => {
  sendJson(res, 200, { info: SHORTFORM_INFO, course: courseMeta(COURSES[DEFAULT_COURSE]), weeks: curriculumSummary(DEFAULT_COURSE) });
});

// ---------------- 관리자: 주차별 도우인 영상 링크 ----------------
route('GET', '/api/admin/videos', async (req, res) => {
  await requireAdmin(req);
  const rows = await db()`SELECT id, week, url, title, creator, note, created_at FROM week_videos ORDER BY week, id`;
  sendJson(res, 200, { videos: rows, weeks: curriculumSummary(DEFAULT_COURSE) });
});

route('POST', '/api/admin/videos', async (req, res, { body }) => {
  const admin = await requireAdmin(req);
  const n = weekNo(body.week);
  if (!isClassWeek(n)) throw new HttpError(400, '숏폼 과정 주차에만 영상을 넣을 수 있습니다.', 'not_class');
  const url = clampStr(body.url, 1000).trim();
  let ok = false;
  try {
    ok = ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    ok = false;
  }
  if (!ok) throw new HttpError(400, '영상 주소는 http:// 또는 https://로 시작해야 합니다.', 'bad_url');
  const [v] = await db()`INSERT INTO week_videos (week, url, title, creator, note) VALUES (${n}, ${url}, ${clampStr(body.title, 200).trim()}, ${clampStr(body.creator, 100).trim()}, ${clampStr(body.note, 300).trim()}) RETURNING id, week, url, title, creator, note, created_at`;
  await log(admin.id, '영상 추가', `${localWeek(n)}주차 · ${v.title || v.url}`.slice(0, 200));
  sendJson(res, 200, { video: v });
});

route('DELETE', '/api/admin/videos/:id', async (req, res, { p }) => {
  const admin = await requireAdmin(req);
  const [v] = await db()`DELETE FROM week_videos WHERE id = ${Number(p.id)} RETURNING week, title, url`;
  if (!v) throw new HttpError(404, '영상을 찾지 못했습니다.', 'no_video');
  await log(admin.id, '영상 삭제', `${localWeek(v.week)}주차 · ${v.title || v.url}`.slice(0, 200));
  sendJson(res, 200, { ok: true });
});

route('GET', '/api/admin/overview', async (req, res) => {
  await requireAdmin(req);
  const counts = await db()`SELECT status, count(*)::int AS n FROM users GROUP BY status`;
  const c = Object.fromEntries(counts.map((x) => [x.status, x.n]));
  const pending = await db()`SELECT id, email, name, picture, created_at FROM users WHERE status = 'pending' ORDER BY created_at ASC LIMIT 50`;
  const weekDone = await db()`SELECT week, count(*)::int AS n FROM progress WHERE completed_at IS NOT NULL GROUP BY week ORDER BY week`;
  const weekStarted = await db()`SELECT week, count(*)::int AS n FROM progress GROUP BY week ORDER BY week`;
  const daily = await db()`SELECT to_char(at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS d, count(DISTINCT user_id)::int AS n FROM activity WHERE at > now() - interval '14 days' AND action IN ('단어 학습', '퀴즈', '작문 제출', '수업 확인') GROUP BY d ORDER BY d`;
  const signups = await db()`SELECT to_char(created_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS d, count(*)::int AS n FROM users WHERE created_at > now() - interval '14 days' GROUP BY d ORDER BY d`;
  const recent = await db()`SELECT a.action, a.detail, a.at, u.name, u.email FROM activity a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.at DESC LIMIT 30`;
  const wr = await db()`SELECT count(*)::int AS n, round(avg(score))::int AS avg FROM writings`;
  const active7 = await db()`SELECT count(*)::int AS n FROM users WHERE last_active_at > now() - interval '7 days'`;
  sendJson(res, 200, {
    counts: { total: Object.values(c).reduce((a, b) => a + b, 0), approved: c.approved || 0, pending: c.pending || 0, rejected: c.rejected || 0, suspended: c.suspended || 0, active7: active7[0].n },
    pending,
    weekDone: Array.from({ length: TOTAL_WEEKS }, (_, i) => { const g = COURSES[DEFAULT_COURSE].offset + i + 1; return { week: i + 1, done: weekDone.find((x) => x.week === g)?.n || 0, started: weekStarted.find((x) => x.week === g)?.n || 0 }; }),
    daily,
    signups,
    writings: wr[0],
    recent,
    approvalMode: await getSetting('approval_mode', 'manual'),
  });
});

route('GET', '/api/admin/users', async (req, res, { url }) => {
  await requireAdmin(req);
  const status = url.searchParams.get('status');
  const rows = await db()`
    SELECT u.id, u.email, u.name, u.picture, u.role, u.status, u.memo, u.created_at, u.approved_at, u.last_login_at, u.last_active_at,
      COALESCE(sum(CASE WHEN p.completed_at IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS done_weeks,
      COALESCE(sum(LEAST(p.words_learned, 45)), 0)::int AS words,
      (SELECT count(*)::int FROM writings w WHERE w.user_id = u.id) AS writings
    FROM users u LEFT JOIN progress p ON p.user_id = u.id
    ${status && status !== 'all' ? db()`WHERE u.status = ${status}` : db()``}
    GROUP BY u.id ORDER BY (u.status = 'pending') DESC, u.created_at DESC`;
  sendJson(res, 200, { users: rows, totalWeeks: TOTAL_WEEKS });
});

route('GET', '/api/admin/users/:id', async (req, res, { p }) => {
  await requireAdmin(req);
  const [u] = await db()`SELECT * FROM users WHERE id = ${Number(p.id)}`;
  if (!u) throw new HttpError(404, '회원을 찾지 못했습니다.', 'no_user');
  const rows = await db()`SELECT * FROM progress WHERE user_id = ${u.id}`;
  const byWeek = Object.fromEntries(rows.map((r) => [r.week, r]));
  const writings = await db()`SELECT id, week, content, feedback, score, created_at FROM writings WHERE user_id = ${u.id} ORDER BY created_at DESC LIMIT 50`;
  const activity = await db()`SELECT action, detail, at FROM activity WHERE user_id = ${u.id} ORDER BY at DESC LIMIT 50`;
  sendJson(res, 200, { user: { ...publicUser(u), memo: u.memo, lastLoginAt: u.last_login_at }, weeks: curriculumSummary().map((w) => ({ ...w, ...weekState(byWeek[w.gid], w.gid) })), writings: withLocalWeek(writings), activity, streak: await streakOf(u.id) });
});

route('POST', '/api/admin/users/:id', async (req, res, { p, body }) => {
  const admin = await requireAdmin(req);
  const id = Number(p.id);
  const [u] = await db()`SELECT * FROM users WHERE id = ${id}`;
  if (!u) throw new HttpError(404, '회원을 찾지 못했습니다.', 'no_user');
  const a = body.action;
  if (u.id === admin.id && ['reject', 'suspend', 'make_student'].includes(a)) throw new HttpError(400, '자기 자신의 권한은 바꿀 수 없습니다.', 'self');
  const label = { approve: '가입 승인', reject: '가입 거절', suspend: '이용 정지', restore: '정지 해제', make_admin: '관리자 지정', make_student: '학습자로 변경', memo: '메모 수정' }[a];
  if (!label) throw new HttpError(400, '알 수 없는 작업입니다.', 'bad_action');
  if (a === 'approve' || a === 'restore') await db()`UPDATE users SET status = 'approved', approved_at = COALESCE(approved_at, now()) WHERE id = ${id}`;
  if (a === 'reject') await db()`UPDATE users SET status = 'rejected' WHERE id = ${id}`;
  if (a === 'suspend') await db()`UPDATE users SET status = 'suspended' WHERE id = ${id}`;
  if (a === 'make_admin') await db()`UPDATE users SET role = 'admin', status = 'approved', approved_at = COALESCE(approved_at, now()) WHERE id = ${id}`;
  if (a === 'make_student') await db()`UPDATE users SET role = 'student' WHERE id = ${id}`;
  if (a === 'memo') await db()`UPDATE users SET memo = ${clampStr(body.memo, 500)} WHERE id = ${id}`;
  await log(id, label, `관리자 ${admin.name}`);
  const [nu] = await db()`SELECT * FROM users WHERE id = ${id}`;
  sendJson(res, 200, { user: publicUser(nu) });
});

route('DELETE', '/api/admin/users/:id', async (req, res, { p }) => {
  const admin = await requireAdmin(req);
  const id = Number(p.id);
  if (id === admin.id) throw new HttpError(400, '자기 자신은 삭제할 수 없습니다.', 'self');
  const [u] = await db()`DELETE FROM users WHERE id = ${id} RETURNING email`;
  if (!u) throw new HttpError(404, '회원을 찾지 못했습니다.', 'no_user');
  await log(admin.id, '회원 삭제', u.email);
  sendJson(res, 200, { ok: true });
});

route('PUT', '/api/admin/settings', async (req, res, { body }) => {
  const admin = await requireAdmin(req);
  if (['manual', 'auto'].includes(body.approvalMode)) {
    await setSetting('approval_mode', body.approvalMode);
    await log(admin.id, '가입 방식 변경', body.approvalMode === 'auto' ? '자동 승인(개방형)' : '관리자 승인');
  }
  sendJson(res, 200, { approvalMode: await getSetting('approval_mode', 'manual') });
});

route('GET', '/api/admin/writings', async (req, res) => {
  await requireAdmin(req);
  const rows = await db()`SELECT w.id, w.week, w.content, w.feedback, w.score, w.created_at, u.name, u.email, u.id AS user_id FROM writings w JOIN users u ON u.id = w.user_id ORDER BY w.created_at DESC LIMIT 100`;
  rows.splice(0, rows.length, ...withLocalWeek(rows));
  sendJson(res, 200, { writings: rows });
});

route('GET', '/api/admin/export.csv', async (req, res) => {
  await requireAdmin(req);
  const rows = await db()`SELECT u.name, u.email, u.role, u.status, u.created_at, u.last_active_at,
    COALESCE(sum(CASE WHEN p.completed_at IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS done_weeks,
    (SELECT count(*)::int FROM writings w WHERE w.user_id = u.id) AS writings
    FROM users u LEFT JOIN progress p ON p.user_id = u.id GROUP BY u.id ORDER BY u.created_at`;
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const st = { approved: '승인', pending: '대기', rejected: '거절', suspended: '정지' };
  const lines = [['이름', '이메일', '역할', '상태', '가입일', '최근 활동', `완료 주차(/${TOTAL_WEEKS})`, '작문 수'].map(esc).join(',')];
  for (const r of rows) lines.push([r.name, r.email, r.role === 'admin' ? '관리자' : '학습자', st[r.status] || r.status, r.created_at && kstDate(r.created_at), r.last_active_at && kstDate(r.last_active_at), r.done_weeks, r.writings].map(esc).join(','));
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('每日十五词_회원목록.csv')}`, 'Cache-Control': 'no-store' });
  res.end('﻿' + lines.join('\r\n'));
});

// ---------------- 정적 파일 ----------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) return false;
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const ext = path.extname(file).toLowerCase();
  const head = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300', 'Accept-Ranges': 'bytes' };
  // 영상은 부분 요청(Range)을 받아야 아이폰 사파리에서 재생되고 앞뒤로 넘길 수 있다
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]));
    let end = m[1] && m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
    if (start >= stat.size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end(), true;
    }
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end(), true;
    fs.createReadStream(file, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...head, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end(), true;
  fs.createReadStream(file).pipe(res);
  return true;
}

registerLms({ route, requireUser, requireAdmin, weekNo });
registerAiLab({ route, requireUser, requireAdmin });
registerAttendance({ route, requireUser, requireAdmin });

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const url = new URL(req.url, 'http://local');
  const pathname = url.pathname;
  try {
    if (pathname === '/healthz') return sendJson(res, 200, { ok: true, db: dbReady(), at: nowIso() });
    if ((req.method === 'GET' || req.method === 'HEAD') && !pathname.startsWith('/api/') && !pathname.startsWith('/auth/') && serveStatic(req, res, pathname)) return;
    const r = routes.find((x) => x.method === req.method && x.re.test(pathname));
    if (!r) {
      if (req.method === 'GET' && !pathname.startsWith('/api/')) return serveStatic(req, res, '/') || sendJson(res, 404, { error: '없는 주소입니다.' });
      throw new HttpError(404, '없는 주소입니다.', 'not_found');
    }
    if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-ms'] !== '1') throw new HttpError(403, '허용되지 않은 요청입니다.', 'csrf');
    const m = r.re.exec(pathname);
    const p = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readJsonBody(req) : {};
    await r.handler(req, res, { url, p, body });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status >= 500) console.error(`[오류] ${req.method} ${pathname}`, e);
    if (res.headersSent) return res.end();
    if (pathname.startsWith('/auth/')) return redirect(res, `/#/?login=${e.code === 'no_db' ? 'nodb' : 'fail'}`);
    sendJson(res, status, { error: status === 500 ? '서버에서 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.' : e.message, code: e.code || 'error' });
  }
});

server.requestTimeout = 120_000;
initDb()
  .then(() => loadCourseWeeks())
  .catch((e) => console.error('[DB] 연결 실패:', e.message))
  .finally(() => {
    server.listen(config.port, () => {
      console.log(`숏폼 중국어 서버 시작: ${config.baseUrl} (포트 ${config.port})`);
      console.log(`  가입 알림 메일: ${mailReady() ? `켜짐 → ${config.notifyTo.join(', ')}` : '꺼짐 (SMTP_HOST·SMTP_USER·SMTP_PASS·SIGNUP_NOTIFY_TO 설정 필요)'}`);
      console.log(`  구글 로그인: ${config.googleReady ? '설정됨' : '미설정'} · DB: ${dbReady() ? '연결됨' : '미연결'} · AI: ${config.aiReady ? '설정됨' : '미설정'} · 관리자: ${config.adminEmails.join(', ') || '(없음)'}`);
    });
  });
process.on('SIGTERM', () => server.close(() => process.exit(0)));
