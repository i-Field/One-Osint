# One OSINT Dashboard  

![One OSINT Dashboard — авторская иллюстрация](./src/assets/images/osint_editorial_hero_1798469066402.jpg)

Бесплатный личный OSINT-дэшборд для **iPhone 16 Pro (iOS Safari PWA)** и десктопа.  
Работает без подписок, без платных API и без платного Apple Developer Account.

## Архитектура

```text
iPhone Safari PWA  →  Cloudflare Worker (GET-прокси)  →  Бесплатные публичные API
```

- **Frontend / PWA**: `manifest.webmanifest`, `sw.js`, PNG-иконки (`180×180`, `192×192`, `512×512`, `maskable`), safe-area для Dynamic Island и Home Indicator iPhone 16 Pro.
- **Прокси (`worker.js` и `server.ts`)**: только `GET`, жёсткий allowlist доменов (`rdap.org`, `dns.google`, `crt.sh`, `web.archive.org`, `internetdb.shodan.io`, `raw.githubusercontent.com`), запрет `localhost`/приватных IP/метаданных (включая редиректы), лимит ответа **2 МБ**, таймаут **10 сек**, CORS под ваш домен (`ALLOWED_ORIGIN`).
- **Опциональный HIBP**: вызывается только если вы сами добавили свой API-ключ в настройках. Без ключа запросы не отправляются — показывается статус «Нет ключа» и прямая ссылка на HaveIBeenPwned.

## Бесплатные модули

1. **Username checker (WhatsMyName)** — загружает актуальную базу `wmn-data.json` из GitHub, поддерживает категории и батчи, проверяет совпадения по `e_code`/`e_string`/`m_code`/`m_string`.
2. **Домен / IP** — RDAP (с авто-переходом на RIR/регистратора), DNS over HTTPS (`A`, `AAAA`, `MX`, `NS`, `TXT`, `CNAME`, `SOA`, `CAA`, `_dmarc`), `crt.sh` (субдомены + издатели сертификатов), Wayback CDX, Shodan InternetDB (авто-переход с найденного IP домена).
3. **Email** — синтаксис и нормализация, MX/SPF/DMARC через DoH, проверка disposable-доменов, ссылка на Gravatar и опциональная проверка HaveIBeenPwned по ключу пользователя.
4. **Телефон** — офлайн-валидация и форматирование через `libphonenumber-js` (E.164, международный, национальный, RFC3966, страна) и ссылки на открытые поисковики. Без «баз номеров».
5. **Изображения** — локальный предпросмотр в браузере (ничего никуда не загружается автоматически) + кнопки перехода в Google Lens, TinEye, Yandex Images и Bing Visual Search.
6. **IMEI / устройство** — клиентская проверка контрольной суммы Luhn и TAC + прямые ссылки на IMEI.info, iUnlocker, SNDeepinfo и Apple Check Coverage.
7. **Shortcuts** — URL-схемы (`/?type=domain&value=example.com&run=1` и справочная `oneosint://check?type=...&value=...`) для 5 быстрых команд iPhone.
8. **Экспорт и история** — локальная история в `localStorage`, экспорт отчётов в JSON и Markdown.
9. **Файлы деплоя** — встроенный просмотр, копирование и скачивание `worker.js`, `manifest.webmanifest`, `sw.js`, `README.md` и авторских иллюстраций.

## Деплой за 10 минут (бесплатно)

### 1. Cloudflare Worker (3 минуты)
1. Войдите в бесплатный аккаунт [Cloudflare Dashboard](https://dash.cloudflare.com).
2. Перейдите в **Workers & Pages → Create → Create Worker**.
3. Назовите воркер (например, `one-osint-proxy`) и нажмите **Deploy**.
4. Нажмите **Edit code**, полностью вставьте содержимое `public/worker.js` и нажмите **Deploy**.
5. В настройках воркера (**Settings → Variables**) добавьте переменную `ALLOWED_ORIGIN` со значением вашего домена PWA (например, `https://username.github.io` или `https://one-osint.pages.dev`).
6. Скопируйте URL воркера (`https://one-osint-proxy.<account>.workers.dev`).

### 2. Хостинг PWA на Cloudflare Pages или GitHub Pages (4 минуты)
**Cloudflare Pages (рекомендуется):**
1. Залейте репозиторий на GitHub.
2. В Cloudflare **Workers & Pages → Create → Pages → Connect to Git**.
3. Build command: `npm run build`, Build output directory: `dist`.
4. Откройте выданный адрес `https://<project>.pages.dev` и укажите его в `ALLOWED_ORIGIN` воркера.

**GitHub Pages (автоматически через GitHub Actions):**
1. В репозитории откройте **Settings → Pages → Build and deployment → Source** и выберите **GitHub Actions** (если оставить «Deploy from a branch», GitHub отдаст несобранный исходник с белым экраном).
2. Файл `.github/workflows/deploy.yml` уже добавлен — при каждом пуше в `main` он сам выполнит `npm run build` (с `base: './'`) и опубликует папку `dist/`.
3. Укажите `https://<user>.github.io` в `ALLOWED_ORIGIN` воркера.

### 3. Установка на iPhone 16 Pro (1 минута)
1. Откройте URL приложения в **Safari**.
2. Нажмите **Поделиться → На экран «Домой»**.
3. Запустите **One OSINT** с домашнего экрана — приложение откроется в standalone-режиме.
4. Откройте **Настройки → URL Cloudflare Worker** и вставьте URL вашего воркера (если хостите статическую версию отдельно).

### 4. Быстрые команды Apple Shortcuts (2 минуты)
Откройте вкладку **Shortcuts** — там готовы 5 ссылок для копирования:
- `Проверить домен`
- `Проверить username`
- `Проверить email`
- `Открыть Lens`
- `Сохранить результат`

В приложении **Команды (Shortcuts)** на iPhone добавьте шаги:
1. **Запросить ввод** (Текст) или **Получить из буфера обмена**.
2. **URL-кодировать** ввод.
3. **Открыть URL**: `https://<ваш-домен>/?type=domain&value=[Кодированный ввод]&run=1`.

> **Честное ограничение iOS без Apple Developer Account ($99/год):**  
> Зарегистрировать нативную системную URL-схему `oneosint://` может только нативное приложение (IPA). В бесплатном PWA Safari открывает универсальные HTTPS-ссылки прямо в установленное приложение — это бесплатная и полностью рабочая альтернатива.

## Честные ограничения бесплатных источников

- **Соцсети и CAPTCHA**: сайты с жёсткой антибот-защитой (403/429/Cloudflare Challenge) честно помечаются как «Ограничено сайтом» со ссылкой для открытия в Safari.
- **HaveIBeenPwned**: бесплатного безключевого API для проверки email-утечек нет. Без собственного ключа запросы не отправляются.
- **Телефон и IMEI**: бесплатных легальных API с полным досье владельца не существует. Выполняется офлайн-валидация (`libphonenumber-js`, алгоритм Luhn) и даются быстрые ссылки.
- **Лимиты `crt.sh` / Wayback**: при высокой нагрузке публичные серверы отвечают медленнее; в настройках можно увеличить таймаут до 15 секунд.
- **Обратный поиск изображений**: загрузка файла без действия пользователя запрещена ради приватности; предпросмотр работает 100% локально.

## Авторские иллюстрации

| Превью | Файл |
| --- | --- |
| Обложка 16:9 (линзы и координатные кольца) | `src/assets/images/osint_editorial_hero_1798469066402.jpg` |
| Эмблема 1:1 (оптическая призма-компас) | `src/assets/images/osint_compass_emblem_1798469067929.jpg` |

![One OSINT Emblem](./src/assets/images/osint_compass_emblem_1798469067929.jpg)

## Безопасность и этика

Инструмент предназначен **только** для работы с публично доступными данными:
- проверка собственных доменов, сертификатов, DNS/DMARC и утечек;
- аудит безопасности инфраструктуры с явного разрешения;
- проверка занятости своих никнеймов и валидация форматов данных.

Запрещено использовать инструмент для доксинга, слежки, преследования, спама, обхода приватности и авторизации.
