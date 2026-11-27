# Tasks

## 1. Имена пакетов и конфигурация сборки

- [x] 1.1 Переименовать npm-пакет в `package.json` в `rewind`, выполнить `npm install` для обновления `package-lock.json` и проверить, что `node -p "require('./package.json').name"` и имя в lock-файле равны `rewind`.
- [x] 1.2 Обновить `src-tauri/tauri.conf.json`: `productName` → `Rewind`, `identifier` → `com.rewind.desktop`, заголовок окна → `Rewind`; проверить, что JSON парсится, а `npm run tauri info` не сообщает об ошибке конфигурации.
- [x] 1.3 Переименовать Cargo-пакет в `src-tauri/Cargo.toml` в `rewind`, библиотеку — в `rewind_lib`, обновить вызов в `src-tauri/src/main.rs`; выполнить `cargo check --manifest-path src-tauri/Cargo.toml`, убедиться, что `Cargo.lock` обновился и сборка проходит.

## 2. Переменные окружения и Rust-код

- [x] 2.1 Заменить `REVIEWVIEWER_OPENCODE_DB` на `REWIND_OPENCODE_DB` в `src-tauri/src/opencode.rs`, включая установку и снятие переменной в тестах; проверить `cargo test --manifest-path src-tauri/Cargo.toml opencode`.
- [x] 2.2 Заменить `REVIEWVIEWER_OPENCODE_SNAPSHOT` и `REVIEWVIEWER_OPENCODE_DB` на `REWIND_*` в `src-tauri/src/snapshot.rs`, а также автора коммитов (`Rewind`, `rewind@example.com`) и префикс временных каталогов `reviewviewer-snapshot-` → `rewind-snapshot-`; проверить `cargo test --manifest-path src-tauri/Cargo.toml snapshot`.
- [x] 2.3 Заменить `REVIEWVIEWER_CODEX_ROOTS` и `REVIEWVIEWER_CODEX_HOME` на `REWIND_*` в `src-tauri/src/codex.rs` и переименовать служебные строки `reviewviewer-codex-*` в тестах; проверить `cargo test --manifest-path src-tauri/Cargo.toml codex`.
- [x] 2.4 Убедиться, что в `src-tauri/src` и `src-tauri/Cargo.toml` не осталось `REVIEWVIEWER_` и `reviewviewer`: поиск должен возвращать пустой результат.

## 3. Интерфейс

- [x] 3.1 Заменить надпись `ReviewViewer` на `Rewind` в шапке `src/App.tsx` и `<title>` в `index.html`; проверить `npm run dev` и увидеть «Rewind» в шапке и заголовке вкладки.
- [x] 3.2 Добавить в `e2e/replay.spec.ts` проверку заголовка страницы и надписи в шапке через `toHaveTitle` и локатор `.brand`; проверить `npm run test:e2e -- e2e/replay.spec.ts`.

## 4. Тесты и фикстуры фронтенда

- [x] 4.1 Обновить фикстурный путь `C:/work/reviewviewer` на `C:/work/rewind` в `src/lib/__tests__/sessionList.test.ts` и проверить `npm test -- sessionList`.
- [x] 4.2 Проверить, что в `src/` не осталось `ReviewViewer`, `reviewviewer` и `REVIEWVIEWER_`, и прогнать `npm test`.

## 5. Документация и релиз

- [x] 5.1 Обновить `README.md`: заголовок и название приложения, все `REVIEWVIEWER_*` → `REWIND_*`, добавить короткую заметку о переименовании и отсутствии алиасов для старых переменных; проверить, что поиск по README не находит старое имя.
- [x] 5.2 Обновить заголовок и описание в `GLOSSARY.md` на «Rewind»; проверить, что поиск по файлу не находит `ReviewViewer`.
- [x] 5.3 Заменить имя и описание релиза в `.github/workflows/release.yml` на «Rewind»; проверить, что в файле не осталось `ReviewViewer`.
- [x] 5.4 Обновить Purpose действующих спек `openspec/specs/codex-sessions/spec.md` и `openspec/specs/claude-sessions/spec.md`, заменив `ReviewViewer` на `Rewind`; проверить `openspec validate codex-sessions --type spec` и `openspec validate claude-sessions --type spec`.

## 6. Интеграционная проверка

- [x] 6.1 Выполнить поиск `ReviewViewer|reviewviewer|REVIEWVIEWER` по актуальным исходникам, конфигурации и документации вне `openspec/` (planning-артефакты и main-спеки обновляются при архивации), исключив `node_modules`, `dist`, `target` и `test-results`; совпадений быть не должно.
- [x] 6.2 Выполнить `npm run check` и `npm run build`; обе команды должны завершиться успешно.
- [x] 6.3 Выполнить `npm run test:e2e`; все сценарии, включая проверку названия, должны пройти.
- [x] 6.4 Выполнить `cargo test --manifest-path src-tauri/Cargo.toml`; все Rust-тесты должны пройти.
- [x] 6.5 Выполнить `npm run release:build` и проверить, что установщики в `src-tauri/target/release/bundle/` содержат имя `Rewind`, а запущенное приложение показывает это имя в заголовке окна.

## 7. Иконки и favicon

- [x] 7.1 Создать мастер `src-tauri/app-icon.svg` с белым символом перемотки на синем фоне, перегенерировать наборы командой `npm run tauri icon src-tauri/app-icon.svg` и проверить `icon.png`, `32x32.png` и прозрачность углов.
- [x] 7.2 Заменить `public/favicon.svg` тем же знаком и проверить совпадение с мастер-файлом по SHA-256.
- [x] 7.3 Добавить в README команду регенерации иконок и проверить, что документированная команда совпадает с выполненной.
- [x] 7.4 Пересобрать установщики после `cargo clean -p rewind --release` через `npm run release:build`, извлечь иконку из `src-tauri/target/release/rewind.exe` и проверить, что бандлы содержат символ перемотки без литер `RV`.
- [x] 7.5 Убедиться, что в актуальных исходниках, конфигурации и документации вне `openspec/` нет `RV`, а единственные изображения вне сгенерированного набора — мастер `src-tauri/app-icon.svg` и `public/favicon.svg`.
- [x] 7.6 Задать `installerIcon` и `uninstallerIcon` в `bundle.windows.nsis`, пересобрать установщик и проверить извлечённую иконку `Rewind_0.1.0_x64-setup.exe`.

## Workflow follow-up

- Заархивировать change после ревью и проверки, что дельта `codex-sessions` перенесла новый сценарий с `REWIND_CODEX_ROOTS` в main-спеку.
- Проверить, что созданная спека `app-identity` появилась в `openspec/specs/` с заполненным Purpose.
