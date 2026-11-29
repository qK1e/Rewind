# Tasks

## 1. Rust: процессы git без окна консоли

- [x] 1.1 Вынести построение команды в `git_command()` с `--git-dir`, `--no-pager`, `core.quotepath=false`, `GIT_OPTIONAL_LOCKS=0`, `GIT_TERMINAL_PROMPT=0` и пустым stdin.
- [x] 1.2 На Windows задать `creation_flags(CREATE_NO_WINDOW)` через `std::os::windows::process::CommandExt`.
- [x] 1.3 Перевести `git()` и `cat-file --batch` на общий построитель команды.

## 2. Rust: экономное чтение шага

- [x] 2.1 Заменить `diff --name-status` на `git diff --raw --no-abbrev -z --no-renames` и разбирать oid блобов из заголовка записи.
- [x] 2.2 Убрать `ls-tree`/`cat-file blob` на каждый файл; читать все блобы шага одним `cat-file --batch` с записью stdin в отдельном потоке.
- [x] 2.3 Разбирать ответ `cat-file --batch` по размеру объекта, превращая `missing` в недоступность снапшотов.
- [x] 2.4 Сохранить прежнюю деградацию: `bad object`/`not found` прекращают обход с частичным результатом, прочие ошибки пропускают только шаг.

## 3. Rust: тесты

- [x] 3.1 Тест разбора `diff --raw`: modify/create/delete, путь с пробелом и кириллицей.
- [x] 3.2 Тест разбора `cat-file --batch`: несколько блобов, пустой блоб, `missing` и обрезанный вывод.
- [x] 3.3 Прогнать `cargo test` в `src-tauri` и `cargo clippy` без новых предупреждений.

## 4. Релиз 0.2.1

- [x] 4.1 Поднять версию до 0.2.1 в `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`.
- [x] 4.2 Собрать MSI и NSIS с ключом подписи updater из `~/.rewind/updater-keys`.
- [x] 4.3 Проверить артефакты и подписи в `src-tauri/target/release/bundle`; замер на сессии «Реализация вехи M0»: 47 шагов, 98 файлов, ~3,2 с, `unavailable` нет.
- [x] 4.4 Открыть установленную 0.2.1 на сессии со снапшотами и убедиться, что окна консоли не появляются.

## 5. Документация и спека

- [x] 5.1 Обновить `README.md`: чтение шага двумя процессами git, `CREATE_NO_WINDOW`, число Rust-тестов.
- [x] 5.2 Добавить delta-спеку `session-loading` и прогнать `openspec validate fix-opencode-git-console-flash --strict`.
- [x] 5.3 Закоммитить изменение (`Add OpenSpec change for snapshot git console flashing`, `Stop showing git console windows when loading snapshots`, `Release v0.2.1`).
- [ ] 5.4 Архивировать change через `openspec archive` после публикации релиза.
