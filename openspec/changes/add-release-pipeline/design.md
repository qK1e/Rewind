# Design

## Context

Мотивация — в `proposal.md`. Спецификаций нет: поведение приложения не меняется.

Факты репозитория: Tauri 2 + Vite 8 + React 19, Rust-тесты в `src-tauri`, e2e в Playwright запускаются с `channel: 'msedge'` и сами поднимают `npm run dev`. `src-tauri/tauri.conf.json` содержит `bundle.targets: "all"` и версию `0.1.0`, `package.json` — `0.0.0`. Каталог `.github` отсутствует. Цели приложения — Windows: WebView2, чтение реестра `Lxss`, WSL-пути.

## Goals / Non-Goals

**Goals:**

- Автоматическая проверка typecheck, lint, unit, e2e и Rust-тестов на каждый push и pull request.
- Воспроизводимая сборка установщиков MSI и NSIS на тег.
- Черновой релиз с артефактами, который человек подтверждает вручную.
- Локальный эквивалент CI одной командой.

**Non-Goals:**

- Подпись установщиков, автообновление, нотаризация, сборки под другие ОС.
- Desktop e2e через `tauri-driver`.
- Публикация в магазины приложений.

## Decisions

**Только Windows-раннер.**
`windows-latest` — единственная ОС, на которой приложение имеет смысл: WSL-интеграция идёт через реестр `Lxss`, e2e требует Edge (он предустановлен на этом образе), для `tauri build` нужен MSVC. Альтернатива — матрица Windows/Linux — удвоила бы время CI без пользы, а сборки под Linux не поддерживаются кодом (`src-tauri/src/codex.rs` читает реестр).

**Один job для проверок, кэш Rust через `Swatinem/rust-cache`.**
Шаги: `actions/checkout`, `actions/setup-node` с кэшем npm, `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e`, `dtolnay/rust-toolchain` (stable), `Swatinem/rust-cache` с `workspaces: src-tauri`, `cargo test --manifest-path src-tauri/Cargo.toml`. Дробление на отдельные job'ы ускорило бы обратную связь, но продублировало бы установку зависимостей; для проекта одного разработчика это не оправдано. Альтернатива — `cargo nextest` — дополнительная зависимость без выигрыша на 22 тестах.

**Playwright не скачивает браузеры.**
Конфиг использует `channel: 'msedge'`, поэтому шаг `npx playwright install` не нужен и не должен появляться: он замедлит CI и может конфликтовать с предустановленным Edge. `webServer` поднимает Vite на 1420 с `reuseExistingServer`, что в чистом раннере означает обычный запуск.

**Отмена устаревших прогонов через `concurrency`.**
`concurrency: group: ci-${{ github.ref }}, cancel-in-progress: true` для CI; для релиза — без отмены, чтобы тег не остался без артефактов.

**Релиз — `tauri-apps/tauri-action`.**
Action уже умеет собирать бандлы, создавать или обновлять релиз и прикладывать артефакты; свой шаг с `gh release upload` пришлось бы поддерживать вручную. Триггер — `push` тегов `v*`, `releaseDraft: true`, `args: --target x86_64-pc-windows-msvc`. Альтернатива — `npm run tauri build` + `softprops/action-gh-release` — больше шагов и свой разбор путей к бандлам.

**Версия проверяется, а не переписывается.**
Отдельный шаг сравнивает `github.ref_name` (`v0.1.0` → `0.1.0`), `package.json.version` и `src-tauri/tauri.conf.json.version` и падает при расхождении. Источник истины — `package.json`, но `tauri.conf.json` остаётся синхронизированным, потому что Tauri берёт версию оттуда. Альтернатива — подставлять версию из тега при сборке — рассинхронизирует исходники и то, что показывает приложение.

**Контрольные суммы считаются в шаге workflow.**
`Get-FileHash` по `*_x64_en-US.msi` и `*_x64-setup.exe` пишет `SHA256SUMS.txt`, который прикладывается к релизу. Это даёт проверяемость без подписи, которая остаётся вне рамок.

**Локальный эквивалент — скрипты `check` и `release:build`.**
`check` = `npm run typecheck && npm run lint && npm test`, `release:build` = `npm run build && npm run tauri build`. Это позволяет воспроизвести CI без установки GitHub Actions локально и не требует новых инструментов вроде `act`.

## Risks / Trade-offs

- **Неподписанные установщики вызывают предупреждение SmartScreen** → ограничение фиксируется в README; подпись — отдельное изменение с секретами сертификата.
- **e2e в CI чувствительны к таймингам `webServer` и системному Edge** → e2e уже работают на системном Edge; при нестабильности добавляется `retries: 1` только для CI через переменную окружения.
- **`windows-latest` меняет версии Edge/Rust → редкие поломки** → Rust закреплён через `dtolnay/rust-toolchain` (stable), Node — через `setup-node` с фиксированной мажорной версией 22.
- **`concurrency` может отменить прогон на промежуточном коммите** → это ожидаемо для CI; для тегов отмена выключена.
- **Черновой релиз требует ручного подтверждения** → это осознанно: неподписанные бандлы не должны уходить в публикацию автоматически.

## Migration Plan

Миграция не нужна: workflows добавляются, версия в `package.json` поднимается до `0.1.0` (совпадает с `tauri.conf.json`), `bundle.targets` сужается до Windows. Откат — удалить workflow-файлы и вернуть `targets: "all"`; сборка вручную продолжает работать.

## Open Questions

- Нужна ли подпись установщиков (сертификат и секреты) — решается позже, не влияет на структуру workflow.
