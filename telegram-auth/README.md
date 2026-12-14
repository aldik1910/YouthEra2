# Вход через Google и Telegram

Оба способа работают через Firebase Authentication на бесплатном плане Spark. Пароли и токены в репозиторий не попадают.

## Google: 3 минуты

1. Firebase Console → проект `tamyr-cd66f` → **Authentication → Sign-in method → Add new provider → Google**. Включить, указать e-mail поддержки, сохранить.
2. **Authentication → Settings → Authorized domains → Add domain**: адрес, где будет сайт, например `hackathon-kz.github.io`. `localhost` там уже есть.
3. Собрать сайт через `integrate.py` (он подставляет `FIREBASE_CONFIG`). Кнопка «Войти через Google» заработает.

Вход открывается во всплывающем окне Google. Если браузер его заблокировал, сайт попросит разрешить всплывающие окна. Вход через переход на страницу Google и обратно (redirect) специально не используется: на GitHub Pages он не работает в браузерах, которые блокируют сторонние cookie.

## Telegram: 15 минут

Telegram подписывает данные пользователя ключом бота. Проверить подпись можно только на сервере: токен бота нельзя класть на сайт. Поэтому нужен маленький сервер `worker.js` на Cloudflare Workers. Он бесплатный, карта не нужна.

### 1. Бот

1. В Telegram открыть **@BotFather** → `/newbot` → придумать имя, например `Tamyr Login`, и username, например `tamyr_login_bot`.
2. Сохранить токен вида `7123456789:AA...`. Это секрет: никому не отправлять и не коммитить.
3. `/setdomain` → выбрать бота → ввести домен сайта, например `hackathon-kz.github.io`. Без этого Telegram не покажет окно входа. `localhost` Telegram не принимает, поэтому проверить можно только на настоящем домене.

### 2. Ключ сервисного аккаунта Firebase

Firebase Console → ⚙ **Project settings → Service accounts → Generate new private key**. Скачается JSON. Из него нужны `client_email` и `private_key`. Файл не коммитить; после настройки воркера его лучше удалить.

### 3. Воркер

1. https://dash.cloudflare.com → **Workers & Pages → Create → Create Worker** → имя `tamyr-tg` → Deploy.
2. **Edit code** → заменить всё содержимым `worker.js` → Deploy.
3. **Settings → Variables and Secrets** → добавить четыре значения типа **Secret**:
   - `BOT_TOKEN`: токен из шага 1;
   - `FB_CLIENT_EMAIL`: `client_email` из JSON;
   - `FB_PRIVATE_KEY`: `private_key` из JSON целиком, вместе со строками `-----BEGIN/END PRIVATE KEY-----`;
   - `ALLOWED_ORIGIN`: адрес сайта без слеша в конце, например `https://hackathon-kz.github.io`.
4. Скопировать адрес воркера вида `https://tamyr-tg.<аккаунт>.workers.dev`.

### 4. Сайт

В начале `frontend/app.js` заполнить:

```js
const TG_BOT_ID='7123456789';                              // цифры до двоеточия в токене
const TG_AUTH_URL='https://tamyr-tg.<аккаунт>.workers.dev';
```

Это не секреты: ID бота и адрес воркера и так видны всем. Пока поля пустые, кнопка Telegram скрыта.

## Как это работает

1. Пользователь жмёт «Войти через Telegram», Telegram показывает своё окно подтверждения.
2. Telegram возвращает сайту `id`, имя и username с подписью `hash`.
3. Сайт отправляет это воркеру. Воркер проверяет подпись (HMAC-SHA256, ключ = SHA256 токена бота) и что данным не больше суток.
4. Воркер выдаёт Firebase custom token с `uid = tg:<id>`. Сайт входит через `signInWithCustomToken`.
5. Мы не храним ни телефон, ни фото: только имя для приветствия. В Firebase у пользователя будет uid `tg:<id>`.
