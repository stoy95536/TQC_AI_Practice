'use strict';
const $ = id => document.getElementById(id);
const KEY = 'tqc-ai-exam-v3', CUSTOM = 'tqc-ai-custom-bank-v3', SESSION = 'tqc-ai-session-v3';
let builtIn = [], bank = [], version = '', session = null, timer = null;
let saved = { versions: {}, history: [] };
try {
  const data = JSON.parse(localStorage.getItem(KEY));
  if (data && typeof data === 'object') saved = { versions: data.versions || {}, history: data.history || [] };
  else {
    const old = JSON.parse(localStorage.getItem('tqc-ai-exam-v2'));
    if (old?.history) saved.history = old.history.map(x => ({ ...x, version: '舊版題庫' }));
  }
} catch (error) { console.warn('成績資料無法讀取', error); }

const persist = () => localStorage.setItem(KEY, JSON.stringify(saved));
const shuffle = items => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const idOf = q => String(q.id);
const state = () => saved.versions[version] ||= { wrong: [], stats: {}, topicStats: {} };
function validQuestion(q) {
  return q && ['string', 'number'].includes(typeof q.id) && String(q.id).trim() &&
    typeof q.topic === 'string' && q.topic.trim() && typeof q.q === 'string' && q.q.trim() &&
    Array.isArray(q.opts) && q.opts.length === 4 &&
    q.opts.every(v => typeof v === 'string' && v.trim()) &&
    Number.isInteger(q.a) && q.a >= 0 && q.a < 4 &&
    (q.why === undefined || typeof q.why === 'string') &&
    (q.source_id === undefined || ['string', 'number'].includes(typeof q.source_id));
}
function validateBank(data) {
  if (!Array.isArray(data) || !data.length) throw Error('題庫需包含至少一題');
  if (data.some(q => !validQuestion(q))) throw Error('題目格式不正確：需有 id、topic、q、四個 opts、a（0 至 3）；why 可為空字串');
  if (new Set(data.map(idOf)).size !== data.length) throw Error('題號 id 不可重複');
  return data;
}
// Hash the full JSON content, including answers and explanations, to isolate browser records.
function bankVersion(data) {
  const text = JSON.stringify(data);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return `v3-${(h >>> 0).toString(16)}-${text.length}`;
}
function setBank(data) {
  bank = validateBank(data);
  version = bankVersion(bank);
  updateHome();
}
function screen(name) {
  ['home', 'exam', 'result'].forEach(id => $(id).hidden = id !== name);
  window.scrollTo(0, 0);
}
function formatTime(seconds) {
  const n = Math.floor(seconds);
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(x => String(x).padStart(2, '0')).join(':');
}
function elapsed() {
  return session.elapsed + (session.paused ? 0 : Math.max(0, Date.now() - session.since) / 1000);
}
function tick() { if (session) $('clock').textContent = formatTime(elapsed()); }
function saveSession(notify = false) {
  if (!session || session.finished) return;
  const snapshot = { ...session, elapsed: elapsed(), since: null, paused: true };
  localStorage.setItem(SESSION, JSON.stringify(snapshot));
  if (notify) alert('測驗進度已儲存。');
}
function storedSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION));
    if (!s || s.version !== version || s.finished || !Array.isArray(s.ids) ||
        s.ids.length !== s.answers?.length || s.ids.length !== s.marks?.length ||
        !s.ids.length || new Set(s.ids).size !== s.ids.length ||
        !s.ids.every(id => bank.some(q => idOf(q) === id)) ||
        !Number.isInteger(s.idx) || s.idx < 0 || s.idx >= s.ids.length ||
        !Number.isFinite(s.elapsed) || s.elapsed < 0) return null;
    return s;
  } catch { return null; }
}
function updateHome() {
  if (!bank.length) return;
  const current = state();
  $('bankChip').textContent = `${bank.length} 題版本`;
  $('bankCount').textContent = bank.length;
  $('fullCount').textContent = bank.length;
  $('seenCount').textContent = Object.values(current.stats).filter(x => x.seen > 0).length;
  $('wrongNum').textContent = `(${current.wrong.length})`;
  $('resumeButton').hidden = !storedSession();
  $('bankNote').textContent = bank === builtIn ? '目前使用內建 questions.json。' : '目前使用此瀏覽器匯入的題庫。';
  $('history').textContent = saved.history.length
    ? '最近成績：' + saved.history.slice(0, 5).map(x => `${x.when} ${Number(x.score).toFixed(2)} 分 [${x.modeLabel || x.mode}]（${x.version === version ? '目前題庫' : '其他版本'}）`).join('｜')
    : '尚無作答紀錄';
  const counts = {};
  bank.forEach(q => counts[q.topic] = (counts[q.topic] || 0) + 1);
  const select = $('chapterSelect'), previous = select.value;
  select.replaceChildren();
  $('topics').replaceChildren();
  Object.entries(counts).forEach(([topic, count]) => {
    const option = new Option(`${topic}（${count} 題）`, topic);
    select.append(option);
    const stat = current.topicStats[topic];
    const item = document.createElement('div');
    item.className = 'topicline';
    item.textContent = `${topic}：${count} 題｜${stat?.seen ? ((stat.seen - stat.wrong) / stat.seen * 100).toFixed(2) + '%' : '尚未作答'}`;
    $('topics').append(item);
  });
  if (counts[previous]) select.value = previous;
}
function modeLabel(mode, topic) {
  return { full: '完整題庫測驗', quick: '快速練習', wrong: '錯題複習', chapter: `${topic}｜章節練習` }[mode];
}
function start(mode) {
  if (!bank.length) return;
  if (storedSession() && !confirm('開始新測驗會覆蓋上次尚未完成的進度。確定嗎？')) return;
  let pool = bank;
  const topic = mode === 'chapter' ? $('chapterSelect').value : null;
  if (mode === 'chapter') pool = bank.filter(q => q.topic === topic);
  if (mode === 'wrong') pool = bank.filter(q => state().wrong.includes(idOf(q)));
  if (!pool.length) { alert(mode === 'wrong' ? '目前沒有錯題。' : '此章節沒有題目。'); return; }
  const selected = mode === 'quick' ? shuffle(pool).slice(0, 10) : shuffle(pool);
  clearInterval(timer);
  session = { version, mode, topic, ids: selected.map(idOf), answers: Array(selected.length).fill(null),
    marks: Array(selected.length).fill(false), idx: 0, elapsed: 0, since: Date.now(), paused: false, finished: false };
  $('mode').textContent = modeLabel(mode, topic);
  saveSession();
  render();
  timer = setInterval(tick, 1000);
  screen('exam');
}
function resume() {
  const previous = storedSession();
  if (!previous) { updateHome(); return; }
  clearInterval(timer);
  session = { ...previous, since: Date.now(), paused: false };
  $('mode').textContent = modeLabel(session.mode, session.topic);
  saveSession();
  render();
  timer = setInterval(tick, 1000);
  screen('exam');
}
function questionAt(i) { return bank.find(q => idOf(q) === session.ids[i]); }
function render() {
  const s = session, i = s.idx, q = questionAt(i), n = s.ids.length;
  $('counter').textContent = `第 ${i + 1} / ${n} 題`;
  $('topic').textContent = q.topic;
  $('question').textContent = q.q;
  const done = s.answers.filter(x => x !== null).length;
  $('progress').style.width = `${done / n * 100}%`;
  $('progress').parentElement.setAttribute('aria-valuenow', String(Math.round(done / n * 100)));
  $('answered').textContent = `已完成 ${done} / ${n} 題`;
  $('mark').textContent = s.marks[i] ? '★ 已標記' : '☆ 標記此題';
  $('options').replaceChildren();
  q.opts.forEach((value, j) => {
    const button = document.createElement('button'), key = document.createElement('span'), label = document.createElement('span');
    button.className = 'option' + (s.answers[i] === j ? ' selected' : '');
    button.setAttribute('aria-pressed', String(s.answers[i] === j));
    key.className = 'key'; key.textContent = 'ABCD'[j]; label.textContent = value;
    button.append(key, label);
    button.onclick = () => { s.answers[i] = j; saveSession(); render(); };
    $('options').append(button);
  });
  $('prev').disabled = i === 0;
  $('next').textContent = i === n - 1 ? '檢查並交卷' : '下一題';
  $('numbers').replaceChildren();
  s.ids.forEach((_, j) => {
    const button = document.createElement('button');
    button.textContent = j + 1;
    button.className = [s.answers[j] !== null ? 'done' : '', s.marks[j] ? 'flag' : '', i === j ? 'active' : ''].join(' ');
    button.setAttribute('aria-label', `第 ${j + 1} 題，${s.answers[j] === null ? '未作答' : '已作答'}${i === j ? '，目前題目' : ''}`);
    button.onclick = () => { s.idx = j; saveSession(); render(); };
    $('numbers').append(button);
  });
  $('pauseOverlay').hidden = !s.paused;
  $('pauseButton').textContent = s.paused ? '繼續作答' : '暫停作答';
  tick();
}
function mark() { session.marks[session.idx] = !session.marks[session.idx]; saveSession(); render(); }
function move(delta) {
  if (delta > 0 && session.idx === session.ids.length - 1) return submit();
  session.idx += delta; saveSession(); render();
}
function togglePause() {
  if (session.paused) { session.paused = false; session.since = Date.now(); }
  else { session.elapsed = elapsed(); session.paused = true; session.since = null; }
  saveSession(); render();
}
function leaveExam() {
  if (!session.paused) togglePause();
  clearInterval(timer); session = null; updateHome(); screen('home');
}
function home() { clearInterval(timer); session = null; updateHome(); screen('home'); }
function submit() {
  if (!session || session.finished || session.paused) return;
  const unanswered = session.answers.filter(x => x === null).length;
  if (!confirm(`已完成 ${session.ids.length - unanswered}/${session.ids.length} 題。${unanswered ? `尚有 ${unanswered} 題未作答。` : ''}確定交卷嗎？`)) return;
  finish();
}
function finish() {
  const s = session;
  s.elapsed = elapsed(); s.paused = true; s.finished = true;
  clearInterval(timer); localStorage.removeItem(SESSION);
  const current = state(), topicResults = {};
  let correct = 0, wrong = 0, unanswered = 0;
  s.ids.forEach((_, i) => {
    const q = questionAt(i), answer = s.answers[i], ok = answer === q.a, id = idOf(q);
    const stat = current.stats[id] ||= { seen: 0, correct: 0, wrong: 0 };
    const topicStat = current.topicStats[q.topic] ||= { seen: 0, wrong: 0 };
    const result = topicResults[q.topic] ||= { total: 0, correct: 0 };
    result.total++;
    if (ok) { correct++; result.correct++; stat.correct++; current.wrong = current.wrong.filter(x => x !== id); }
    else if (answer === null) unanswered++;
    else { wrong++; stat.wrong++; current.wrong = [...new Set([...current.wrong, id])]; }
    if (answer !== null) { stat.seen++; topicStat.seen++; if (!ok) topicStat.wrong++; }
  });
  const score = correct / s.ids.length * 100;
  saved.history.unshift({ when: new Date().toLocaleString('zh-TW'), version, mode: s.mode,
    modeLabel: modeLabel(s.mode, s.topic), score, correct, wrong, unanswered, total: s.ids.length,
    elapsed: s.elapsed, topicResults });
  persist();
  $('resultTitle').textContent = '本次測驗結果';
  $('score').textContent = score.toFixed(2) + ' 分';
  $('score').className = 'score' + (score < 70 ? ' fail' : '');
  $('resultSummary').textContent = `答對 ${correct} 題｜答錯 ${wrong} 題｜未作答 ${unanswered} 題｜總作答時間 ${formatTime(s.elapsed)}｜${score >= 70 ? '合格' : '不合格'}（70 分標準）`;
  $('topicResults').replaceChildren();
  Object.entries(topicResults).forEach(([topic, result]) => {
    const item = document.createElement('div');
    item.className = 'topicline';
    item.textContent = `${topic}：${result.correct}/${result.total}（${(result.correct / result.total * 100).toFixed(2)}%）`;
    $('topicResults').append(item);
  });
  showReview(false); screen('result');
}
function showReview(all) {
  const list = session.ids.map((_, i) => ({ q: questionAt(i), i }))
    .filter(({ q, i }) => all || session.answers[i] !== q.a);
  const container = $('reviews'); container.replaceChildren();
  if (!list.length) { const p = document.createElement('p'); p.textContent = '這次沒有錯題，全部答對！'; container.append(p); return; }
  list.forEach(({ q, i }) => {
    const article = document.createElement('article'), tag = document.createElement('div'), title = document.createElement('h3');
    article.className = 'review'; tag.className = 'reviewTag';
    tag.textContent = `測驗第 ${i + 1} 題｜書本題號 ${q.source_id ?? q.id}｜${q.topic}`;
    title.textContent = q.q; article.append(tag, title);
    q.opts.forEach((value, j) => {
      const p = document.createElement('p');
      p.textContent = `${'ABCD'[j]}. ${value}`;
      article.append(p);
    });
    const answer = document.createElement('p'), correct = document.createElement('p'), result = document.createElement('p');
    answer.textContent = `你的答案：${session.answers[i] === null ? '未作答' : 'ABCD'[session.answers[i]]}`;
    correct.textContent = `正確答案：${'ABCD'[q.a]}`;
    result.textContent = session.answers[i] === null ? '未作答' : session.answers[i] === q.a ? '答對' : '答錯';
    result.className = session.answers[i] === q.a ? 'correct' : 'incorrect';
    article.append(answer, correct, result);
    if (q.why?.trim()) {
      const explanation = document.createElement('p');
      explanation.className = 'explain'; explanation.textContent = '解析／勘誤：' + q.why;
      article.append(explanation);
    }
    container.append(article);
  });
}
function downloadFile(name, content) {
  const link = document.createElement('a'), url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
  link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportBank() { downloadFile('tqc_questions.json', JSON.stringify(bank, null, 2)); }
function exportProgress() { downloadFile('tqc_progress_backup.json', JSON.stringify(saved, null, 2)); }
async function importBank(event) {
  const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
  try {
    const data = validateBank(JSON.parse(await file.text()));
    if (!confirm(`匯入 ${data.length} 題並切換題庫？目前測驗進度會結束，歷史成績仍保留。`)) return;
    localStorage.setItem(CUSTOM, JSON.stringify(data));
    localStorage.removeItem(SESSION); clearInterval(timer); session = null;
    setBank(data); screen('home');
  } catch (error) { alert('匯入失敗：' + error.message); }
}
function restoreBuiltIn() {
  if (!confirm('恢復內建題庫？目前測驗進度會結束，歷史成績仍保留。')) return;
  localStorage.removeItem(CUSTOM); localStorage.removeItem(SESSION);
  clearInterval(timer); session = null; setBank(builtIn); screen('home');
}
function clearProgress() {
  if (!confirm('確定清除所有題庫版本的答題紀錄、錯題與成績嗎？這項操作不能復原。')) return;
  saved = { versions: {}, history: [] };
  localStorage.removeItem(SESSION); clearInterval(timer); session = null;
  persist(); updateHome(); screen('home');
}
async function init() {
  try {
    const response = await fetch('questions.json', { cache: 'no-cache' });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    builtIn = validateBank(await response.json());
    let custom = null;
    try { const raw = localStorage.getItem(CUSTOM); if (raw) custom = validateBank(JSON.parse(raw)); }
    catch (error) { console.warn('匯入題庫無法讀取，改用內建題庫', error); }
    setBank(custom || builtIn);
  } catch (error) {
    $('bankNote').textContent = '題庫載入失敗：' + error.message + '。請透過 HTTP Server 開啟網站。';
    console.error(error);
  }
}
init();
