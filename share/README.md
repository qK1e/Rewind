# Share-сервис Rewind

Отдельный HTTP-сервис для публикации сессий Rewind по ссылке. Desktop-клиент или браузерное демо отправляет подготовленный `session.v1`, сервис хранит его ограниченное время и отдаёт веб-плеер по адресу `/s/<id>` в режиме только для чтения.

Сервис не читает логи агентов и не знает, откуда пришла сессия. Он принимает только sanitized payload, который готовит клиент.

## Требования

- Node.js 22+;
- собранный фронтенд Rewind (`dist/`) — его сервис отдаёт как страницу просмотра;
- для публикации из desktop-приложения — доступ к API с разрешённого origin.

## Быстрый старт

Из корня репозитория:

```bash
npm --prefix share install
npm run build
npm --prefix share run build
npm --prefix share start
```

По умолчанию сервис доступен на `http://localhost:8080`:

- `SHARE_HOST=0.0.0.0`, `SHARE_PORT=8080`;
- ссылки собираются от `SHARE_PUBLIC_URL=http://localhost:8080`;
- данные лежат в `share/data`;
- статика берётся из `../dist`.

Проверка:

```bash
curl http://127.0.0.1:8080/healthz
# {"status":"ok"}
```

Публикация вручную:

```bash
curl -X POST http://localhost:8080/api/shares \
  -H 'Content-Type: application/json' \
  -d '{"session":{"version":1,"source":"generic","title":"Demo","events":[]},"ttlDays":7}'
```

Ответ содержит `url` — откройте его в браузере.

## Разработка

```bash
npm --prefix share run dev        # tsx watch, автоперезапуск
npm --prefix share test           # unit и интеграционные тесты
npm --prefix share run typecheck
npm --prefix share run build      # tsc -> share/dist
```

Для страницы просмотра при разработке нужен собранный `dist` в корне:

```bash
npm run build
```

## Конфигурация

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `SHARE_HOST` | `0.0.0.0` | адрес прослушивания |
| `SHARE_PORT` | `8080` | порт |
| `SHARE_PUBLIC_URL` | `http://localhost:<port>` | база для выдаваемых ссылок и редиректов |
| `SHARE_DATA_DIR` | `./data` | каталог публикаций и временных файлов |
| `SHARE_STATIC_DIR` | `../dist` | собранный веб-клиент |
| `SHARE_UPLOAD_TOKEN` | не задан | если задан, публикация требует `Authorization: Bearer <token>` |
| `SHARE_ALLOWED_ORIGINS` | Tauri и localhost:1420 | origins для CORS публикации и отзыва |
| `SHARE_MAX_BYTES` | `26214400` | предел размера payload |
| `SHARE_DEFAULT_TTL_DAYS` | `7` | срок жизни, если клиент не указал |
| `SHARE_RATE_LIMIT` | `10` | публикаций с одного IP за окно |
| `SHARE_RATE_WINDOW_SECONDS` | `600` | длина окна ограничения частоты |
| `SHARE_TRUST_PROXY` | `false` | доверять `X-Forwarded-For` |

Поддерживаемые сроки жизни — `7` и `30` дней. Токен отзыва генерируется для каждой публикации отдельно; на диске хранится только его SHA-256.

## HTTP API

| Метод | Путь | Назначение |
| --- | --- | --- |
| `GET` | `/healthz` | проверка работоспособности |
| `GET` | `/api/config` | лимиты: `maxBytes`, `ttlDays`, `defaultTtlDays` |
| `POST` | `/api/shares` | публикация `{ session, ttlDays }` |
| `GET` | `/api/shares/:id` | чтение payload |
| `DELETE` | `/api/shares/:id` | отзыв по `Authorization: Bearer <deleteToken>` |

Ошибки имеют вид `{ "error": { "code": "...", "message": "..." } }`. Основные коды: `invalid_payload`, `unsupported_version`, `invalid_ttl`, `payload_too_large`, `rate_limited`, `unauthorized`, `not_found`, `expired`, `origin_not_allowed`.

## Хранилище

```
data/
  shares/
    <id>.json.gz       # gzip-payload session.v1
    <id>.meta.json     # createdAt, expiresAt, size, title, SHA-256 deleteToken
  tmp/                 # временные файлы, невидимые для чтения
```

Payload пишется во временный файл и атомарно переименовывается, поэтому прерванная запись не открывается по ссылке. После `expiresAt` чтение возвращает `410`, а физическая очистка выполняется раз в час для записей, истёкших более 24 часов назад.

## Docker

```bash
docker compose -f share/docker-compose.yml up --build
```

`docker-compose.yml` собирает фронтенд и сервис, публикует порт `8080` и хранит данные в томе `rewind-share-data`. В образе сервис работает от непривилегированного пользователя, а `HEALTHCHECK` обращается к `/healthz`.

## Тесты

Сервис покрыт unit- и интеграционными тестами: конфигурация, хранилище и атомарная запись, идентификаторы и секреты, HTTP API, CORS, лимиты, логирование и отдача статики.

```bash
npm --prefix share test
```

Сквозной сценарий публикации и просмотра:

```bash
npx playwright test e2e/share-session.spec.ts
```

## Ограничения

- один узел и файловое хранилище: нет репликации и горизонтального масштабирования;
- ссылку может открыть любой, у кого она есть; авторизации зрителя нет;
- сервис не ищет секреты в тексте сессии — клиент санитизирует только пути и служебные идентификаторы;
- продление публикации не поддерживается: повторная публикация создаёт новую ссылку.

Подробности о санитизации, приватности, reverse proxy, бэкапе и диагностике — в [docs/SHARING.md](../docs/SHARING.md).
