// Тесты Worker без сети: fetch к Gemini подменяется заглушкой
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { parseInput, buildPrompt, parseReport, buildReport } from '../src/index.js';

const ORIGIN = 'http://localhost:8000';
const env = { GEMINI_API_KEY: 'test-key', ALLOWED_ORIGINS: ORIGIN };
const good = { lang: 'ru', home: 'Актобе', now: 'Астана', spec: 'IT и связь',
  numbers: { salHome: 470, salNow: 639, rentHome: 135, rentNow: 230, minHome: 68, minNow: 75, leftHome: 267, leftNow: 333 },
  orgs: ['Казахтелеком', 'Билайн'] };
const req = (body, origin = ORIGIN, method = 'POST') =>
  new Request('https://w.example/', { method, headers: { Origin: origin, 'Content-Type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body) : undefined });

test('parseInput отбрасывает одинаковые города и битые числа', () => {
  assert.equal(parseInput({ ...good, now: 'Актобе' }), null);
  assert.equal(parseInput({ ...good, numbers: { ...good.numbers, salHome: 'много' } }), null);
  assert.ok(parseInput(good));
});

test('parseInput режет лишнее: не больше 15 организаций, без HTML', () => {
  const i = parseInput({ ...good, orgs: Array(40).fill('<b>Орг</b>'), extra: 'ignored' });
  assert.equal(i.orgs.length, 15);
  assert.ok(!i.orgs[0].includes('<'));
  assert.equal(i.extra, undefined);
});

test('промпт содержит только присланные цифры', () => {
  const p = buildPrompt(parseInput(good));
  assert.match(p, /зарплата 470/);
  assert.match(p, /Казахтелеком; Билайн/);
});

test('чужой домен получает 403 и не вызывает Gemini', async () => {
  let called = false;
  globalThis.fetch = async () => { called = true; };
  const r = await worker.fetch(req(good, 'https://evil.example'), env);
  assert.equal(r.status, 403);
  assert.equal(called, false);
});

test('без ключа — 503 not_configured', async () => {
  const r = await worker.fetch(req(good), { ...env, GEMINI_API_KEY: '' });
  assert.equal(r.status, 503);
});

test('успешный ответ Gemini возвращается текстом, ключ уходит в заголовке', async () => {
  let sent;
  globalThis.fetch = async (url, opts) => { sent = opts;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Объяснение' }] } }] }), { status: 200 }); };
  const r = await worker.fetch(req(good), env);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).text, 'Объяснение');
  assert.equal(sent.headers['x-goog-api-key'], 'test-key');
  assert.ok(!sent.body.includes('test-key'));
});

test('пустой или заблокированный ответ — 502 с причиной', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 });
  const r = await worker.fetch(req(good), env);
  assert.equal(r.status, 502);
  assert.equal((await r.json()).reason, 'SAFETY');
});

test('ошибка Gemini (например, 429) — 502, сайт покажет запасной текст', async () => {
  globalThis.fetch = async () => new Response('{}', { status: 429 });
  const r = await worker.fetch(req(good), env);
  assert.equal(r.status, 502);
});

test('основная модель перегружена (503) — отвечает запасная', async () => {
  const urls = [];
  globalThis.fetch = async (url, opts) => { urls.push(url);
    if (urls.length === 1) return new Response(JSON.stringify({ error: { message: 'high demand' } }), { status: 503 });
    assert.equal(JSON.parse(opts.body).generationConfig.thinkingConfig.thinkingLevel, 'low');
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Запасная' }] } }] }), { status: 200 }); };
  const r = await worker.fetch(req(good), env);
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.text, 'Запасная');
  assert.equal(d.model, 'gemini-3.6-flash');
  assert.match(urls[0], /gemini-3\.8-flash/);
});

test('неверный ключ (400) — не перебираем модели, отдаём причину', async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return new Response(JSON.stringify({ error: { message: 'API key not valid.' } }), { status: 400 }); };
  const r = await worker.fetch(req(good), env);
  const d = await r.json();
  assert.equal(r.status, 502);
  assert.equal(n, 1);
  assert.equal(d.reason, 'API key not valid.');
});

test('основная модель молчит — после паузы подключается запасная, основная отменяется', async () => {
  let aborted = false;
  globalThis.fetch = (url, opts) => {
    if (/gemini-3\.8-flash/.test(url)) return new Promise((_, rej) => opts.signal.addEventListener('abort', () => { aborted = true; rej(new Error('abort')); }));
    return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Быстрая' }] } }] }), { status: 200 }));
  };
  const t0 = Date.now();
  const r = await worker.fetch(req(good), { ...env, HEDGE_MS: '200' });
  const d = await r.json();
  assert.equal(d.text, 'Быстрая');
  assert.equal(d.model, 'gemini-3.6-flash');
  assert.ok(Date.now() - t0 < 2000);
  assert.ok(aborted);
});

test('основная модель — gemini-3.8-flash в режиме low, вызывается одна, если ответила', async () => {
  const sent = [];
  globalThis.fetch = async (url, opts) => { sent.push([url, JSON.parse(opts.body)]);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ок' }] } }] }), { status: 200 }); };
  await worker.fetch(req(good), env);
  assert.equal(sent.length, 1);
  assert.match(sent[0][0], /gemini-3\.8-flash/);
  assert.equal(sent[0][1].generationConfig.thinkingConfig.thinkingLevel, 'low');
});

test('одна модель вернула пустой ответ — пробуем следующую, в ответе список попыток', async () => {
  const urls = [];
  globalThis.fetch = async (url) => { urls.push(url);
    if (urls.length === 1) return new Response(JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }] }), { status: 200 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Ок' }] } }] }), { status: 200 }); };
  const r = await worker.fetch(req(good), env);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.model, 'gemini-3.6-flash');
  assert.deepEqual(d.tried, [{ model: 'gemini-3.8-flash', status: 'empty', reason: 'MAX_TOKENS' }]);
});

test('модель снята (404) — сразу пробуем следующую', async () => {
  const urls = [];
  globalThis.fetch = async (url) => { urls.push(url);
    if (urls.length === 1) return new Response(JSON.stringify({ error: { message: 'no longer available' } }), { status: 404 });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Pro' }] } }] }), { status: 200 }); };
  const d = await (await worker.fetch(req(good), env)).json();
  assert.equal(d.model, 'gemini-3.6-flash');
  assert.equal(urls.length, 2);
});

test('все модели «перегружены» — каждую пробуем ещё раз, вторая попытка 3.8 отвечает', async () => {
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(url.match(/models\/([^:]+)/)[1]);
    const n = calls.filter(c => c === 'gemini-3.8-flash').length;
    if (calls.at(-1) === 'gemini-3.8-flash' && n === 2) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Со второго раза' }] } }] }), { status: 200 });
    return new Response(JSON.stringify({ error: { message: 'high demand' } }), { status: 503 }); };
  const d = await (await worker.fetch(req(good), { ...env, RETRY_MS: '50' })).json();
  assert.equal(d.text, 'Со второго раза');
  assert.equal(d.model, 'gemini-3.8-flash');
});

test('при постоянной перегрузке: все 7 моделей + один повтор 3.8, затем 502 со списком попыток', async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return new Response(JSON.stringify({ error: { message: 'high demand' } }), { status: 503 }); };
  const r = await worker.fetch(req(good), { ...env, RETRY_MS: '50' });
  const d = await r.json();
  assert.equal(r.status, 502);
  assert.equal(n, 8);
  assert.equal(d.tried.length, 8);
});

test('3.8 и сильные запасные перегружены — отвечает слабая 2.5-flash', async () => {
  globalThis.fetch = async (url, opts) => {
    if (/gemini-2\.5-flash:/.test(url)) {
      assert.equal(JSON.parse(opts.body).generationConfig.thinkingConfig.thinkingBudget, 0);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Слабая, но ответила' }] } }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: { message: 'high demand' } }), { status: 503 }); };
  const d = await (await worker.fetch(req(good), { ...env, RETRY_MS: '50' })).json();
  assert.equal(d.model, 'gemini-2.5-flash');
});

/* Режим «отчёт»: сравнение двух городов */
const rep = { mode: 'report', lang: 'ru', spec: 'Медицина', housing: '1-комн. квартира', cities: [
  { name: 'Актобе', wage: 410, specWage: 300, staff: 15000, sal: 193, rent: 0, pm: 67, left: 126, parents: true },
  { name: 'Атырау', wage: 750, specWage: 383, staff: 12013, sal: 230, rent: 180, pm: 67, left: -16 }] };

test('parseReport: два разных города, числа проверяются, null = нет данных', () => {
  assert.ok(parseReport(rep));
  assert.equal(parseReport({ ...rep, cities: [rep.cities[0]] }), null);
  assert.equal(parseReport({ ...rep, cities: [rep.cities[0], { ...rep.cities[1], name: 'Актобе' }] }), null);
  assert.equal(parseReport({ ...rep, cities: [rep.cities[0], { ...rep.cities[1], rent: 'дорого' }] }), null);
  assert.equal(parseReport({ ...rep, cities: [rep.cities[0], { ...rep.cities[1], staff: -5 }] }), null);
  const i = parseReport({ ...rep, cities: [rep.cities[0], { ...rep.cities[1], specWage: null, staff: null }] });
  assert.match(buildReport(i), /Атырау: .*в сфере нет данных/);
});

test('промпт отчёта содержит только присланные факты обоих городов', () => {
  const p = buildReport(parseReport(rep));
  assert.match(p, /Актобе: средняя зарплата в регионе 410/);
  assert.match(p, /живёт у родителей/);
  assert.match(p, /Атырау: .*не хватает 16/);
  assert.doesNotMatch(p, /-16/);
  assert.match(p, /аренда 180 \(78% зарплаты начинающего; аренда меньше зарплаты\)/);
  assert.match(p, /зарплата начинающего — в городе Атырау на 37 больше/);
  assert.match(p, /остаток в месяц — в городе Атырау на 142 меньше/);
  assert.match(p, /работников в сфере 12013/);
});

test('отчёт идёт с отдельной инструкцией и возвращает текст', async () => {
  let sent;
  globalThis.fetch = async (url, opts) => { sent = JSON.parse(opts.body);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Деньги: …' }] } }] }), { status: 200 }); };
  const r = await worker.fetch(req(rep), env);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).text, 'Деньги: …');
  assert.match(sent.system_instruction.parts[0].text, /Ровно четыре блока/);
});
