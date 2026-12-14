/* Тамыр · ИИ-пояснение расчёта (Cloudflare Worker → Gemini API)
   Зачем: школьнику трудно понять, что значат цифры «остаётся N тыс. ₸». Модель объясняет их простыми словами
   и предлагает три пути в сфере в родном городе, опираясь ТОЛЬКО на присланные цифры и список организаций.
   Безопасность:
   - ключ Gemini хранится в секрете Worker (env.GEMINI_API_KEY), в браузер не попадает;
   - сайт присылает только структурированные поля (город, сфера, суммы, названия организаций), промпт собирается здесь,
     поэтому через сайт нельзя отправить произвольный запрос к модели;
   - персональных данных нет: ни имени, ни контактов, ни школы;
   - запросы принимаются только с доменов из env.ALLOWED_ORIGINS. */

/* Модели по убыванию силы. Основная — gemini-3.8-flash (с ключом проекта проверено 14.12.2026: отвечает;
   pro-модели gemini-4-carbon / gemini-3.1-pro-preview / gemini-pro-latest с этим ключом не отвечают).
   3.8-flash — в режиме low: в medium при перегрузке Google она не успевала ответить за минуту, а в low отвечает за ~40 с.
   Если 3.8 не смогла (перегружена 503/429, снята 404, молчит дольше HEDGE_MS) — подключаем модели послабее,
   которые отвечают почти всегда. Перегруженную 3.8 пробуем ещё раз через RETRY_MS.
   Уровни «думания» — по документации Gemini API (раздел Thinking): у flash-lite 3.x — minimal, у 2.5 — thinkingBudget: 0. */
const MODELS = [
  ['gemini-3.8-flash', { thinkingLevel: 'low' }],
  ['gemini-3.6-flash', { thinkingLevel: 'low' }],
  ['gemini-3.5-flash', { thinkingLevel: 'low' }],
  ['gemini-3.5-flash-lite', { thinkingLevel: 'minimal' }],
  ['gemini-3.1-flash-lite', { thinkingLevel: 'minimal' }],
  ['gemini-2.5-flash', { thinkingBudget: 0 }],
  ['gemini-2.5-flash-lite', { thinkingBudget: 0 }],
];
const HEDGE_MS = 20000; // сколько ждём основную модель, прежде чем параллельно звать запасную
const HEDGE_NEXT_MS = 8000; // между запасными — короче, чтобы до слабых, но быстрых моделей дошла очередь
const RETRY_MS = 5000; // пауза перед повтором модели, ответившей «перегружено»
const DEADLINE_MS = 55000; // сайт ждёт 60 с
const MAX_ORGS = 15;

const SYSTEM = {
  ru: `Ты помогаешь школьнику 16–17 лет из Казахстана понять сравнение двух городов.
Правила:
- Используй только цифры и организации из запроса. Не придумывай зарплаты, вакансии, адреса, телефоны и проценты.
- Не уговаривай остаться и не стыди за отъезд: уехать — нормальный выбор. Твоя задача — показать возможности.
- Пиши просто, на «ты», без markdown, заголовков и эмодзи. До 120 слов, три коротких абзаца:
  1) что значат цифры (одно-два предложения, с суммами из запроса);
  2) три пути в этой сфере в родном городе: профессия и, если подходит, одна организация из списка (точное название);
  3) один следующий шаг: договориться о встрече с организацией (экскурсия, день рядом со специалистом или разговор).
- Если список организаций пуст, не называй организации и предложи поискать в 2GIS.`,
  kk: `Сен Қазақстандағы 16–17 жастағы оқушыға екі қаланы салыстыруды түсінуге көмектесесің.
Ережелер:
- Тек сұраудағы сандар мен ұйымдарды қолдан. Жалақы, бос орын, мекенжай, телефон, пайызды ойдан шығарма.
- Қалуға үгіттеме және кеткені үшін ұялтпа: кету — қалыпты таңдау. Сенің міндетің — мүмкіндіктерді көрсету.
- Қарапайым жаз, «сен» деп, markdown-сыз, тақырыпсыз, эмодзисіз. 120 сөзге дейін, үш қысқа абзац:
  1) сандар нені білдіреді (сұраудағы сомалармен бір-екі сөйлем);
  2) туған қаладағы осы саладағы үш жол: мамандық және, сәйкес келсе, тізімдегі бір ұйым (нақты атауы);
  3) бір келесі қадам: ұйыммен кездесуге келісу (экскурсия, маманның қасында бір күн немесе әңгіме).
- Ұйымдар тізімі бос болса, ұйым атама және 2GIS-тен іздеуді ұсын.`,
};

/* Режим «отчёт»: сравнение двух городов по фактам из Тамыра (БНС, Krisha.kz). Ответ — 4 блока с подписями,
   чтобы сайт показал их карточками. */
const SYSTEM_REPORT = {
  ru: `Ты пишешь короткий отчёт для школьника 16–17 лет из Казахстана: сравнение двух городов для работы в его сфере.
Правила:
- Используй только факты из запроса (БНС и Krisha.kz). Ничего не считай сам: доли, разницы и «больше/меньше» бери готовыми из запроса. Не придумывай цифры, вакансии, организации, климат, экологию, цены, которых нет в запросе.
- Будь честным и нейтральным: у каждого города назови и сильную, и слабую сторону, если факты это позволяют. Не уговаривай ни уехать, ни остаться.
- Пиши просто, на «ты», без markdown, звёздочек и эмодзи. Суммы — в тыс. ₸, как в запросе. Отрицательных сумм не пиши: говори «не хватает N тыс. ₸». Всего до 170 слов.
- Ровно четыре блока, каждый с новой строки и начинается с подписи и двоеточия:
Деньги: зарплата и сколько остаётся в каждом городе, разница.
Жильё: аренда и её доля в зарплате.
Работа в сфере: средняя зарплата и число работников в сфере в каждом городе; если данных нет — так и скажи.
Итог: кому какой город подойдёт больше и что проверить самому (1–2 предложения).`,
  kk: `Сен Қазақстандағы 16–17 жастағы оқушыға қысқа есеп жазасың: оның саласында жұмыс істеу үшін екі қаланы салыстыру.
Ережелер:
- Тек сұраудағы фактілерді қолдан (ҰСБ және Krisha.kz). Өзің ештеңе есептеме: үлесті, айырманы және «көп/аз» дегенді сұраудан дайын ал. Сұрауда жоқ сандарды, бос орындарды, ұйымдарды, климатты, экологияны ойдан шығарма.
- Әділ және бейтарап бол: фактілер мүмкіндік берсе, әр қаланың күшті де, әлсіз де жағын ата. Кетуге де, қалуға да үгіттеме.
- Қарапайым жаз, «сен» деп, markdown-сыз, жұлдызшасыз, эмодзисіз. Сомалар — мың ₸, сұраудағыдай. Теріс сома жазба: «N мың ₸ жетпейді» де. Барлығы 170 сөзге дейін.
- Дәл төрт блок, әрқайсысы жаңа жолдан, белгі мен қос нүктеден басталады:
Ақша: әр қаладағы жалақы және қанша қалады, айырмасы.
Тұрғын үй: жалдау және оның жалақыдағы үлесі.
Саладағы жұмыс: әр қаладағы саладағы орташа жалақы және жұмыскерлер саны; дерек жоқ болса — солай айт.
Қорытынды: қай қала кімге көбірек сай келеді және өзің нені тексеру керек (1–2 сөйлем).`,
};

const str = (v, max = 80) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max) : '');
const num = v => (Number.isFinite(v) && Math.abs(v) < 1e5 ? Math.round(v) : null);

/* Проверка входа: всё лишнее отбрасываем, строки обрезаем */
export function parseInput(body) {
  if (!body || typeof body !== 'object') return null;
  const lang = body.lang === 'kk' ? 'kk' : 'ru';
  const home = str(body.home), now = str(body.now), spec = str(body.spec);
  const n = body.numbers || {};
  const numbers = {};
  for (const k of ['salHome', 'salNow', 'rentHome', 'rentNow', 'minHome', 'minNow', 'leftHome', 'leftNow']) {
    const v = num(n[k]);
    if (v === null) return null;
    numbers[k] = v;
  }
  if (!home || !now || !spec || home === now) return null;
  const orgs = Array.isArray(body.orgs) ? body.orgs.map(o => str(o, 60)).filter(Boolean).slice(0, MAX_ORGS) : [];
  return { lang, home, now, spec, numbers, orgs, parents: body.parents === true };
}

/* Вход отчёта: два города с фактами. Числа — тыс. ₸ (численность — человек), null — данных нет */
export function parseReport(body) {
  if (!body || typeof body !== 'object' || body.mode !== 'report') return null;
  const lang = body.lang === 'kk' ? 'kk' : 'ru';
  const spec = str(body.spec), housing = str(body.housing, 40);
  if (!spec || !housing || !Array.isArray(body.cities) || body.cities.length !== 2) return null;
  const opt = v => (v === null || v === undefined ? null : Number.isFinite(v) && v >= 0 && v < 1e7 ? Math.round(v) : undefined);
  const cities = [];
  for (const c of body.cities) {
    if (!c || typeof c !== 'object') return null;
    const name = str(c.name);
    const x = { name };
    for (const k of ['wage', 'sal', 'rent', 'pm', 'left']) { const v = num(c[k]); if (v === null) return null; x[k] = v; }
    for (const k of ['specWage', 'staff']) { const v = opt(c[k]); if (v === undefined) return null; x[k] = v; }
    if (!name) return null;
    x.parents = c.parents === true;
    cities.push(x);
  }
  if (cities[0].name === cities[1].name) return null;
  return { mode: 'report', lang, spec, housing, cities };
}

/* Модель плохо считает, поэтому все сравнения считаем здесь и даём готовыми словами:
   доля аренды в зарплате, «не хватает» вместо минуса, разницы между городами. */
export function buildReport(i) {
  const kk = i.lang === 'kk';
  const [a, b] = i.cities;
  const left = v => (v < 0 ? (kk ? `${-v} жетпейді` : `не хватает ${-v}`) : (kk ? `${v} қалады` : `остаётся ${v}`));
  const share = c => (c.rent === 0 ? 0 : Math.round(c.rent / c.sal * 100));
  const rentVsSal = c => c.rent === 0 ? '' : kk
    ? ` (жалақының ${share(c)}%-ы; жалдау жалақыдан ${c.rent > c.sal ? 'көп' : 'аз'})`
    : ` (${share(c)}% зарплаты начинающего; аренда ${c.rent > c.sal ? 'больше' : 'меньше'} зарплаты)`;
  const diff = (x, y, u = '') => { const d = y - x; return d === 0 ? (kk ? 'бірдей' : 'одинаково') : kk
    ? `${b.name} қаласында ${Math.abs(d)}${u} ${d > 0 ? 'көп' : 'аз'}` : `в городе ${b.name} на ${Math.abs(d)}${u} ${d > 0 ? 'больше' : 'меньше'}`; };
  const line = c => kk
    ? `${c.name}: өңірдегі орташа жалақы ${c.wage}; саладағы орташа жалақы ${c.specWage ?? 'дерек жоқ'}; саладағы жұмыскерлер ${c.staff ?? 'дерек жоқ'} адам; жаңа бастаған маманның қолға жалақысы ${c.sal}; жалдау ${c.rent}${c.parents ? ' (ата-анасымен тұрады)' : rentVsSal(c)}; ең төменгі күнкөріс ${c.pm}; ${left(c.left)}.`
    : `${c.name}: средняя зарплата в регионе ${c.wage}; средняя зарплата в сфере ${c.specWage ?? 'нет данных'}; работников в сфере ${c.staff ?? 'нет данных'} чел.; зарплата начинающего на руки ${c.sal}; аренда ${c.rent}${c.parents ? ' (живёт у родителей)' : rentVsSal(c)}; прожиточный минимум ${c.pm}; ${left(c.left)}.`;
  const cmp = kk
    ? `Дайын салыстыру (${b.name} мен ${a.name}): бастаушы жалақысы — ${diff(a.sal, b.sal)}; айлық қалдық — ${diff(a.left, b.left)}; жалдау — ${diff(a.rent, b.rent)}` +
      (a.specWage != null && b.specWage != null ? `; саладағы орташа жалақы — ${diff(a.specWage, b.specWage)}` : '') +
      (a.staff != null && b.staff != null ? `; саладағы жұмыскерлер — ${diff(a.staff, b.staff, ' адам')}` : '') + '.'
    : `Готовое сравнение (${b.name} против ${a.name}): зарплата начинающего — ${diff(a.sal, b.sal)}; остаток в месяц — ${diff(a.left, b.left)}; аренда — ${diff(a.rent, b.rent)}` +
      (a.specWage != null && b.specWage != null ? `; средняя зарплата в сфере — ${diff(a.specWage, b.specWage)}` : '') +
      (a.staff != null && b.staff != null ? `; работников в сфере — ${diff(a.staff, b.staff, ' чел.')}` : '') + '.';
  return (kk
    ? `Сала: ${i.spec}. Тұрғын үй: ${i.housing}. Сомалар мың ₸, айына. Дереккөздер: ҰСБ 2026 ж. III тоқсан, Krisha.kz 25.11.2026.\n`
    : `Сфера: ${i.spec}. Жильё: ${i.housing}. Суммы в тыс. ₸ в месяц. Источники: БНС III кв. 2026, Krisha.kz на 25.11.2026.\n`)
    + i.cities.map(line).join('\n') + '\n' + cmp;
}

export function buildPrompt(i) {
  const n = i.numbers;
  if (i.lang === 'kk') {
    return `Туған қала: ${i.home}. Салыстыратын қала: ${i.now}. Сала: ${i.spec}. Барлығы мың ₸, айына, қолға.
${i.home}: жалақы ${n.salHome}, жалдау ${n.rentHome}${i.parents ? ' (ата-анасымен тұрады)' : ''}, ең төменгі күнкөріс ${n.minHome}, қалады ${n.leftHome}.
${i.now}: жалақы ${n.salNow}, жалдау ${n.rentNow}, ең төменгі күнкөріс ${n.minNow}, қалады ${n.leftNow}.
${i.home} қаласындағы осы саланың ұйымдары (OpenStreetMap): ${i.orgs.length ? i.orgs.join('; ') : 'тізім бос'}.`;
  }
  return `Родной город: ${i.home}. Город для сравнения: ${i.now}. Сфера: ${i.spec}. Всё в тыс. ₸ в месяц, на руки.
${i.home}: зарплата ${n.salHome}, аренда ${n.rentHome}${i.parents ? ' (живёт у родителей)' : ''}, прожиточный минимум ${n.minHome}, остаётся ${n.leftHome}.
${i.now}: зарплата ${n.salNow}, аренда ${n.rentNow}, прожиточный минимум ${n.minNow}, остаётся ${n.leftNow}.
Организации этой сферы в городе ${i.home} (OpenStreetMap): ${i.orgs.length ? i.orgs.join('; ') : 'список пуст'}.`;
}

function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = origin && allowed.includes(origin);
  return {
    ok,
    headers: {
      'Access-Control-Allow-Origin': ok ? origin : 'null',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  };
}

const json = (data, status, headers) =>
  new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });

/* Запускает модели по очереди с подстраховкой и возвращает первый удачный ответ.
   {ok:true,text,model} или {ok:false,err:{error,...}}. Все таймеры и запросы гасятся в конце. */
function race(key, body, hedgeMs = HEDGE_MS, retryMs = RETRY_MS) {
  return new Promise(resolve => {
    const ctl = new AbortController();
    const timers = [];
    const queue = MODELS.map((m, i) => ({ m, again: i === 0 })); // основной модели — один повтор после «перегружено»
    let running = 0, waiting = 0, done = false;
    let last = { error: 'timeout' };
    const tried = []; // причина отказа каждой попытки — для диагностики (ключа там нет)
    const start = Date.now();
    const finish = r => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      ctl.abort();
      resolve(r);
    };
    const settle = () => {
      if (!done && running === 0 && waiting === 0 && queue.length === 0) finish({ ok: false, err: { ...last, tried } });
    };
    const launch = () => {
      if (done || queue.length === 0) return;
      const job = queue.shift();
      const m = job.m;
      running++;
      if (queue.length) timers.push(setTimeout(launch, m === MODELS[0] ? hedgeMs : Math.min(hedgeMs, HEDGE_NEXT_MS)));
      fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m[0]}:generateContent`, {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: body(m),
      }).then(async r => {
        if (!r.ok) {
          // Короткая причина от Gemini (например «API key not valid»). Ключа в ней нет.
          const raw = await r.text().catch(() => '');
          const x = raw.match(/"message"\s*:\s*"([^"]{0,300})"/);
          last = { error: 'upstream', status: r.status, model: m[0], reason: (x ? x[1] : raw.replace(/\s+/g, ' ')).slice(0, 200) };
          tried.push({ model: m[0], status: r.status, reason: last.reason.slice(0, 120) });
          // Ошибка ключа — другие модели не помогут
          if (r.status === 401 || r.status === 403 || /api key/i.test(last.reason)) return finish({ ok: false, err: last });
          // «Перегружено» (503/429) — временно: повторим эту модель через retryMs, если хватает времени
          if ((r.status === 503 || r.status === 429) && job.again && DEADLINE_MS - (Date.now() - start) > retryMs + 10000) {
            waiting++;
            timers.push(setTimeout(() => { waiting--; queue.push({ m, again: false }); launch(); }, retryMs));
          }
          return 'next';
        }
        const data = await r.json().catch(() => null);
        const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
        // Пустой ответ (модель потратила лимит на «размышления», MAX_TOKENS, фильтр) — это сбой одной модели,
        // а не всего запроса: записываем причину и пробуем следующую модель
        if (!text) {
          last = { error: 'empty', model: m[0], reason: data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || null };
          tried.push({ model: m[0], status: 'empty', reason: last.reason });
          return 'next';
        }
        finish({ ok: true, text: text.slice(0, 1500), model: m[0], tried });
      }).catch(() => {
        if (!done) { last = { error: 'upstream_unreachable', model: m[0] }; tried.push({ model: m[0], status: 'timeout' }); }
        return 'next';
      }).then(v => {
        running--;
        if (done) return;
        if (v === 'next') launch(); // временная ошибка — сразу пробуем следующую модель
        settle();
      });
    };
    timers.push(setTimeout(() => finish({ ok: false, err: { ...last, tried } }), DEADLINE_MS));
    launch();
  });
}

export default {
  async fetch(request, env) {
    const c = cors(request.headers.get('Origin'), env);
    if (request.method === 'OPTIONS') return new Response(null, { status: c.ok ? 204 : 403, headers: c.headers });
    if (request.method !== 'POST') return json({ error: 'method' }, 405, c.headers);
    if (!c.ok) return json({ error: 'origin' }, 403, c.headers);
    if (!env.GEMINI_API_KEY) return json({ error: 'not_configured' }, 503, c.headers);
    if (Number(request.headers.get('Content-Length') || 0) > 4000) return json({ error: 'too_large' }, 413, c.headers);

    let input;
    try { const b = await request.json(); input = b && b.mode === 'report' ? parseReport(b) : parseInput(b); } catch { input = null; }
    if (!input) return json({ error: 'bad_input' }, 400, c.headers);

    const body = m => JSON.stringify({
      system_instruction: { parts: [{ text: (input.mode === 'report' ? SYSTEM_REPORT : SYSTEM)[input.lang] }] },
      contents: [{ role: 'user', parts: [{ text: input.mode === 'report' ? buildReport(input) : buildPrompt(input) }] }],
      generationConfig: { maxOutputTokens: input.mode === 'report' ? 1600 : 1200, temperature: 0.4, ...(m[1] ? { thinkingConfig: m[1] } : {}) },
    });
    const result = await race(env.GEMINI_API_KEY, body, Number(env.HEDGE_MS) || HEDGE_MS, Number(env.RETRY_MS) || RETRY_MS); // HEDGE_MS в env — только для тестов
    return json(result.ok ? { text: result.text, model: result.model, tried: result.tried } : result.err, result.ok ? 200 : 502, c.headers);
  },
};
