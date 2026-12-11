'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const questions = JSON.parse(fs.readFileSync(path.join(root, 'questions.json'), 'utf8'));
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const storage = new Map();

function element() {
  return {
    children: [], textContent: '', value: '', hidden: false, style: {}, className: '',
    parentElement: { setAttribute() {} },
    classList: { toggle() {} },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = [...items]; },
    setAttribute() {},
  };
}
async function load() {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    createElement: element, body: element(),
  };
  const context = vm.createContext({
    document, window: { scrollTo() {} }, console, Date, Math, Blob,
    Option: function(text, value) { return { textContent: text, value }; },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    fetch: async url => ({ ok: true, json: async () => questions }),
    setInterval: () => 1, clearInterval() {}, setTimeout() {},
    confirm: () => true, alert() {},
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
  });
  vm.runInContext(app, context);
  await new Promise(resolve => setImmediate(resolve));
  return { context, elements, run: code => vm.runInContext(code, context) };
}

(async () => {
  assert.equal(questions.length, 126);
  assert.deepEqual(Object.values(questions.reduce((out, q) => {
    out[q.topic] = (out[q.topic] || 0) + 1; return out;
  }, {})), [36, 36, 54]);

  const h = await load();
  assert.equal(h.elements.get('bankCount').textContent, 126);
  for (const [correctCount, expected, pass] of [
    [126, '100.00', true], [63, '50.00', false],
    [89, '70.63', true], [88, '69.84', false],
  ]) {
    h.run('start("full")');
    const ids = Array.from(h.run('session.ids'));
    assert.equal(ids.length, 126);
    assert.equal(new Set(ids).size, 126);
    assert.deepEqual(new Set(ids), new Set(questions.map(q => String(q.id))));
    const answerById = new Map(questions.map(q => [String(q.id), q.a]));
    const answers = ids.map((id, i) => i < correctCount ? answerById.get(id) : (answerById.get(id) + 1) % 4);
    h.run(`session.answers = ${JSON.stringify(answers)}; finish()`);
    assert.equal(h.elements.get('score').textContent, expected + ' 分');
    assert.equal(h.elements.get('score').className.includes('fail'), !pass);
    assert.match(h.elements.get('resultSummary').textContent, new RegExp(`答對 ${correctCount} 題`));
    assert.equal(h.elements.get('topicResults').children.length, 3);
  }
  h.run('start("wrong")');
  assert.equal(h.run('session.ids.length'), h.run('state().wrong.length'));
  h.run('session = null; localStorage.removeItem(SESSION)');

  h.run('start("full")');
  h.run('session.answers[0] = 1; saveSession()');
  const fresh = await load();
  assert.equal(fresh.elements.get('resumeButton').hidden, false);
  fresh.run('resume()');
  assert.equal(fresh.run('session.answers[0]'), 1);
  assert.equal(fresh.run('session.ids.length'), 126);

  fresh.elements.get('chapterSelect').value = questions[0].topic;
  fresh.run('session = null; localStorage.removeItem(SESSION); start("chapter")');
  assert.equal(fresh.run('session.ids.length'), 36);
  fresh.run('session = null; localStorage.removeItem(SESSION); start("quick")');
  assert.equal(fresh.run('session.ids.length'), 10);

  const custom = [{ id: 'x', topic: '自訂', q: '問題？', opts: ['一', '二', '三', '四'], a: 0, why: '' }];
  await fresh.run(`importBank({target:{files:[{text:async()=>${JSON.stringify(JSON.stringify(custom))}}],value:''}})`);
  assert.equal(fresh.run('bank.length'), 1);
  assert.equal(fresh.elements.get('bankCount').textContent, 1);
  fresh.run('start("full")');
  assert.equal(fresh.run('session.ids.length'), 1);
  assert.equal(fresh.run('state().wrong.length'), 0);
  fresh.run('restoreBuiltIn()');
  assert.equal(fresh.run('bank.length'), 126);
  assert.equal(fresh.run('saved.history.length'), 4);
  fresh.run('start("full"); session.answers.fill(null); finish(); showReview(true)');
  assert.match(fresh.elements.get('resultSummary').textContent, /答錯 0 題｜未作答 126 題/);
  assert.equal(fresh.elements.get('reviews').children.length, 126);
  const firstReview = fresh.elements.get('reviews').children[0];
  assert.match(firstReview.children[0].textContent, /書本題號/);
  assert.equal(firstReview.children.filter(x => /^[ABCD]\. /.test(x.textContent)).length, 4);
  console.log('PASS: 126 題與章節、完整測驗唯一題序、四組分數門檻、重新載入續答、章節／快速模式、任意題數匯入與版本隔離');
})().catch(error => { console.error(error); process.exitCode = 1; });
