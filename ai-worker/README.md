# ai-worker — ИИ-пояснение расчёта (Cloudflare Worker → Gemini)

Бэкенд помощника на сайте. Сайт (`frontend/assistant.js`) присылает только город, сферу, суммы расчёта
и названия организаций сферы из каталога; промпт собирается здесь, ключ Gemini в браузер не попадает.

## Запуск

```bash
cd ai-worker
npx wrangler secret put GEMINI_API_KEY   # ключ вводится вручную, в репозиторий не попадает
npx wrangler deploy
```

После деплоя впишите адрес воркера в `frontend/assistant.js`:

```js
const ASSISTANT_URL='https://tamyr-ai.<аккаунт>.workers.dev';
```

Домены сайта, с которых разрешены запросы, — `ALLOWED_ORIGINS` в `wrangler.toml`.

## Тесты

```bash
cd ai-worker
npm test        # node --test test/, без сети: Gemini подменяется заглушкой
```

## Запрос и ответ

`POST /`, JSON:

```json
{ "lang": "ru", "home": "Актобе", "now": "Астана", "spec": "IT и связь", "parents": false,
  "numbers": { "salHome": 470, "salNow": 639, "rentHome": 135, "rentNow": 230,
               "minHome": 68, "minNow": 75, "leftHome": 267, "leftNow": 333 },
  "orgs": ["Казахтелеком", "Билайн"] }
```

Ответ `200 {"text": "...", "model": "gemini-..."}` или ошибка (`400 bad_input`, `403 origin`, `503 not_configured`,
`502` с причиной от Gemini). Суммы — тыс. ₸ в месяц. Сервер укладывается в 55 с, сайт ждёт 60 с.

`check-models.ps1` — проверка, какие модели Gemini отвечают с вашим ключом (Windows PowerShell).
`bns-sources.md` — ссылки на бюллетени БНС по регионам.
