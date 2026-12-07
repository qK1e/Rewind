# Tasks

## 1. Правка спецификации

- [x] 1.1 Обновить требование `Адрес share-сервиса` в `specs/session-sharing/spec.md`: официальный сервер по умолчанию, приоритет адреса из сборки и сохранённого адреса. Проверка: `openspec validate default-share-server --strict`.

## 2. Реализация

- [x] 2.1 В `src/core/share/config.ts` добавить официальный адрес `https://rewind.palych.site` как значение по умолчанию, если `VITE_SHARE_BASE_URL` не задан. Проверка: `npm run typecheck`.
- [x] 2.2 Обновить `src/core/share/__tests__/config.test.ts`: адрес по умолчанию, приоритет `localStorage`, отбрасывание некорректного переопределения. Проверка: `npm test`.

## 3. Документация и changelog

- [x] 3.1 Описать адрес по умолчанию и порядок переопределения в `README.md` и `docs/SHARING.md`.
- [x] 3.2 Добавить запись в `CHANGELOG.md` в `[Unreleased]` → `Changed`.

## 4. Проверки

- [x] 4.1 Запустить `npm run check`, `npm run build`, `openspec validate default-share-server --strict`. Проверка: все команды завершаются успешно.
