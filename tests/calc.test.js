// Тесты расчёта Тамыра. Запуск из папки tamyr: node --test tests/  (Node 18+, без зависимостей)
// Числа сняты с текущей версии сайта (начинающий специалист, на руки, тыс. ₸ в месяц).
// Тест ловит поломки формул, но не доказывает верность исходных данных БНС и Krisha.kz.
const test = require('node:test');
const assert = require('node:assert/strict');
const { juniorNetLeft, verdictKey, netPay, leftover, salary, city } = require('../frontend/calc.js');

const cases = [
  ['trade', 'aktobe', 210, 8],
  ['trade', 'astana', 300, -6],
  ['it', 'aktobe', 254, 52],
  ['it', 'astana', 539, 234],
  ['edu', 'aktobe', 209, 6],
  ['edu', 'astana', 263, -43],
];

for (const [spec, cityKey, sal, left] of cases) {
  test(`${spec} · ${cityKey}: зарплата ${sal}, остаток ${left}`, () => {
    const r = juniorNetLeft(spec, cityKey);
    assert.equal(r.sal, sal);
    assert.equal(r.left, left);
  });
}

test('вывод: минус в обоих городах', () => assert.equal(verdictKey(-24, -65), 'neg'));
test('вывод: минус в одном городе', () => assert.equal(verdictKey(10, -5), 'neg'));
test('вывод: почти равны', () => assert.equal(verdictKey(60, 49), 'eq'));
test('вывод: дома больше', () => assert.equal(verdictKey(60, 10), 'more'));
test('вывод: дома меньше', () => assert.equal(verdictKey(10, 60), 'less'));

test('остаток = зарплата − аренда − прожиточный минимум', () => {
  assert.equal(leftover(300000, 135000, 67629), 97371);
});

test('на руки: ОПВ 10%, ВОСМС 2%, ИПН 10% после вычета 30 МРП', () => {
  // 300 000 − 30 000 − 6 000 − 10% × (264 000 − 129 750) = 250 575
  assert.equal(netPay(300000), 250575);
});

const { REG_DATA, hasReal } = require('../frontend/calc.js');
test('зарплата по сфере = реальная средняя БНС по отрасли в регионе, если работников ≥ 300', () => {
  assert.equal(salary('trade', 'astana'), REG_DATA.astana.trade[0]);
  assert.equal(salary('it', 'aktobe', 'astana'), REG_DATA.aktobe.it[0]);
});

test('нет реальных данных хотя бы в одном городе — оценка для обоих (сравниваем одинаково посчитанное)', () => {
  assert.equal(hasReal('agro', 'turkistan'), false);
  assert.equal(salary('agro', 'turkistan'), Math.round(403738 * city('turkistan').wage / 463834));
  assert.equal(salary('agro', 'aktobe', 'turkistan'), Math.round(403738 * city('aktobe').wage / 463834));
});

/* ===== Калькулятор: выбор городов, ссылки, сохранённые расчёты, поиск ===== */
const { CITIES, SPECS, HOME_KEYS, pairOk, parseCalc, payFor, compare, norm, matches, MED_RATIO, th } = require('../frontend/calc.js');

test('один и тот же город нельзя выбрать дважды', () => {
  assert.equal(pairOk('aktobe', 'aktobe'), false);
  assert.equal(pairOk('aktobe', 'astana'), true);
  assert.equal(pairOk('aktobe', null), false);
  assert.equal(pairOk(null, 'astana'), false);
  assert.equal(pairOk('aktobe', 'nowhere'), false);
});

test('родной город — только регионы, без Астаны, Алматы и Шымкента', () => {
  for (const k of ['astana', 'almaty', 'shymkent']) assert.ok(!HOME_KEYS.includes(k));
  assert.equal(HOME_KEYS.length, Object.keys(CITIES).length - 3);
});

test('ссылка: правильный расчёт читается, флаги приводятся к 0/1', () => {
  assert.deepEqual(parseCalc({ h: 'aktobe', n: 'astana', s: 'it', p: '0', j: '1', r: '1' }),
    { h: 'aktobe', n: 'astana', s: 'it', p: 0, j: 1, r: 1, a: '1' });
  // без флагов — как на сайте по умолчанию: не у родителей, начинающий, на руки, 1-комн.
  assert.deepEqual(parseCalc({ h: 'oral', n: 'almaty', s: 'med' }),
    { h: 'oral', n: 'almaty', s: 'med', p: 0, j: 1, r: 1, a: '1' });
});

test('ссылка: мусор и одинаковые города отклоняются', () => {
  for (const bad of [null, undefined, 'x', {}, { h: 'aktobe', n: 'aktobe', s: 'it' }, { h: 'astana', n: 'aktobe', s: 'it' },
    { h: 'aktobe', n: 'astana', s: 'toString' }, { h: 'aktobe', n: 'astana', s: '__proto__' }, { h: '<script>', n: 'astana', s: 'it' }])
    assert.equal(parseCalc(bad), null, JSON.stringify(bad));
});

test('зарплата: переключатели «начинающий» и «на руки»', () => {
  const g = salary('it', 'astana');
  assert.equal(payFor('it', 'astana', 0, 0), g);
  assert.equal(payFor('it', 'astana', 1, 0), Math.round(g * MED_RATIO));
  assert.equal(payFor('it', 'astana', 0, 1), netPay(g));
  assert.equal(payFor('it', 'astana', 1, 1), netPay(g * MED_RATIO));
});

test('пример с главной: Актобе → Астана, IT, начинающий, на руки = 52 / 234', () => {
  const R = compare({ h: 'aktobe', n: 'astana', s: 'it', p: 0, j: 1, r: 1 });
  assert.equal(R.real, true);
  assert.equal(th(R.hs), 254); assert.equal(th(R.ns), 539);
  assert.equal(R.lhK, 52); assert.equal(R.lnK, 234);
  assert.equal(R.verdict, 'less');
});

test('у родителей дома аренда = 0, в другом городе аренда остаётся', () => {
  const a = compare({ h: 'aktobe', n: 'astana', s: 'it', p: 0, j: 1, r: 1 });
  const b = compare({ h: 'aktobe', n: 'astana', s: 'it', p: 1, j: 1, r: 1 });
  assert.equal(b.hr, 0);
  assert.equal(b.lh - a.lh, city('aktobe').rent);
  assert.equal(b.ln, a.ln);
});

test('порог: при пороговой зарплате в другом городе остаётся столько же, сколько дома', () => {
  for (const s of Object.keys(SPECS)) for (const n of ['astana', 'almaty', 'atyrau']) {
    const R = compare({ h: 'aktobe', n, s, p: 0, j: 1, r: 1 });
    assert.equal(R.need - R.nr - R.npm, R.lh, `${s} → ${n}`);
    assert.equal(R.showNeed, R.lh > 0);
  }
});

test('расчёт не выдаёт NaN ни для одной пары городов и сферы', () => {
  for (const h of HOME_KEYS) for (const n of Object.keys(CITIES)) if (h !== n) for (const s of Object.keys(SPECS))
    for (const p of [0, 1]) for (const j of [0, 1]) for (const r of [0, 1]) {
      const R = compare({ h, n, s, p, j, r });
      for (const k of ['hs', 'ns', 'lh', 'ln', 'need']) assert.ok(Number.isFinite(R[k]), `${h}/${n}/${s}/${k}`);
      assert.ok(['neg', 'eq', 'more', 'less'].includes(R.verdict));
    }
});

test('на руки меньше, чем до налогов, и не отрицательно', () => {
  for (const g of [0, 50000, 129750, 300000, 1000000, 5000000]) {
    const n = netPay(g);
    assert.ok(n >= 0 && n <= g, String(g));
  }
});

test('поиск: регистр, ё и казахские буквы не мешают', () => {
  assert.equal(norm('Ақтөбе'), 'актобе');
  assert.ok(matches('Ақтөбе Актобе', 'актобе'));
  assert.ok(matches('Актобе Ақтөбе', 'АҚТӨБЕ'));
  assert.ok(matches('Өскемен Усть-Каменогорск', 'усть каменогорск'));
  assert.ok(matches('Семей', ''));
  assert.ok(!matches('Астана', 'алматы'));
});

/* ===== Выбор жилья: 1/2/3-комн. (Krisha.kz, 25.11.2026) или общежитие (BES.media, 2026–2027) ===== */
const { rentOf, RENT23 } = require('../frontend/calc.js');
test('аренда по типу жилья: 1-комн. по умолчанию, 2- и 3-комн. из таблицы Krisha', () => {
  assert.equal(rentOf('aktobe', '1'), 135000);
  assert.equal(rentOf('aktobe', '2'), 170000);
  assert.equal(rentOf('astana', '3'), 450000);
  assert.equal(Object.keys(RENT23).length, Object.keys(CITIES).length);
});
test('общежитие: Астана и Алматы 40 тыс., остальные 21,5 тыс. (верхняя граница диапазона)', () => {
  assert.equal(rentOf('astana', 'd'), 40000);
  assert.equal(rentOf('almaty', 'd'), 40000);
  assert.equal(rentOf('aktobe', 'd'), 21500);
  assert.equal(rentOf('shymkent', 'd'), 21500);
});
test('расчёт учитывает жильё в обоих городах; неизвестное значение = 1-комн.', () => {
  const R = compare({ h: 'aktobe', n: 'astana', s: 'it', p: 0, j: 1, r: 1, a: 'd' });
  assert.equal(R.hr, 21500); assert.equal(R.nr, 40000);
  assert.equal(parseCalc({ h: 'aktobe', n: 'astana', s: 'it', a: '9' }).a, '1');
  assert.equal(parseCalc({ h: 'aktobe', n: 'astana', s: 'it', a: '2' }).a, '2');
  const P = compare({ h: 'aktobe', n: 'astana', s: 'it', p: 1, j: 1, r: 1, a: '3' });
  assert.equal(P.hr, 0); assert.equal(P.nr, 450000);
});
