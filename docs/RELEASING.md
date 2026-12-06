# Сборка и релиз

Документ описывает локальную сборку установщиков, релизный workflow и настройку подписи. Пользовательская документация находится в [README](../README.md).

## Локальная сборка

```bash
npm run release:build   # build + tauri build → MSI и NSIS
```

Результат лежит в `src-tauri/target/release/bundle/msi/*.msi` и `src-tauri/target/release/bundle/nsis/*-setup.exe`.

Иконки приложения генерируются из `src-tauri/app-icon.svg`:

```bash
npm run tauri icon src-tauri/app-icon.svg
```

## Changelog и версия

Все изменения, заметные пользователю, записываются в `CHANGELOG.md` в секцию `[Unreleased]` по категориям Added, Changed и Fixed. Формат — Keep a Changelog, язык — русский.

Перед релизом:

```bash
npm run release:check                 # версии и непустая секция changelog
npm run release:prepare -- X.Y.Z      # версия во всех файлах + секция changelog
npm run release:notes                 # заметки версии в release-notes.md
```

`release:prepare` обновляет `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` и `src-tauri/Cargo.lock`. Если секции `[X.Y.Z]` ещё нет, он переименовывает `[Unreleased]` в неё и добавляет новую пустую `[Unreleased]`. Если секция уже создана вручную, она остаётся без дублей. Git-коммит и тег скрипт не создаёт.

`release:check` также сверяет `Cargo.toml` и `Cargo.lock`, поэтому расхождение версий ловится до сборки. Тот же скрипт запускается в CI и в релизном workflow.

## Релизный workflow

Релиз запускается пушем тега `vX.Y.Z` (например, `v1.0.0`). Workflow `.github/workflows/release.yml`:

1. запускает `release:check`: версия тега, пяти файлов версии и непустая секция `[X.Y.Z]` в changelog обязательны;
2. извлекает заметки версии в `release-notes.md` и передаёт их в `releaseBody`; `tauri-action` записывает их в `notes` файла `latest.json`, откуда приложение читает заметки обновления;
3. требует секрет `TAURI_SIGNING_PRIVATE_KEY` и падает с понятным сообщением, если ключа нет;
4. при наличии сертификата импортирует PFX и подписывает MSI и NSIS через Authenticode с timestamp;
5. собирает бандлы под `x86_64-pc-windows-msvc` и артефакты обновления (`.sig` для MSI и NSIS, `latest.json`);
6. дописывает в тело GitHub Release предупреждение о черновике и отсутствии подписи; это делается после формирования `latest.json`, чтобы служебный текст не попал в заметки приложения;
7. проверяет подписи установщиков, наличие `latest.json` с `windows-x86_64`, `.sig` и совпадение `notes` с changelog, затем загружает `SHA256SUMS.txt`;
8. создаёт **черновой** GitHub Release с MSI, NSIS, артефактами обновления, `.sig`, `latest.json` и `SHA256SUMS.txt`.

Черновик нужно проверить и опубликовать вручную. Обновление становится доступным установленным копиям только после публикации: endpoint `/releases/latest` не видит черновики. Первую версию с автообновлением нужно установить вручную — прежние сборки не знают о канале обновления.

Пользователи видят заметки трижды: в баннере обновления до установки, один раз в диалоге «Что нового» после перезапуска и в любой момент в «О программе». Changelog встроен в приложение, поэтому работает без сети.

## Подпись и автообновление

При подозрении на компрометацию ключей или сертификата действуйте по [docs/KEY_ROTATION.md](KEY_ROTATION.md): старые сборки после смены ключа updater потребуют ручной установки.

Установщики и артефакты обновления подписываются двумя независимыми ключами:

- **Authenticode** подтверждает издателя установщика для Windows SmartScreen. Нужен сертификат code signing от доверенного CA; приватный ключ хранится в PFX.
- **Tauri updater** защищает канал доставки: приложение принимает обновление только с подписью, совпадающей с публичным ключом в `src-tauri/tauri.conf.json`.

### Ключи обновления

Сгенерируйте пару ключей один раз:

```powershell
npm run tauri signer generate -- -w "$env:USERPROFILE\.rewind\rewind.key"
```

Команда создаст `rewind.key` (приватный) и `rewind.key.pub` (публичный). Публичный ключ уже встроен в `src-tauri/tauri.conf.json`; если вы генерируете свою пару, замените `plugins.updater.pubkey` на содержимое `.pub`. Приватный ключ и пароль сохраните в менеджере секретов и резервной копии — при потере ключа обновления перестанут устанавливаться, а ротация потребует ручной установки новой версии.

### Секреты GitHub Actions

Добавьте в Settings → Secrets and variables → Actions:

| Секрет | Назначение |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | Содержимое приватного ключа updater (файл `rewind.key`) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Пароль приватного ключа updater |
| `WINDOWS_CERTIFICATE` | PFX сертификата Authenticode в base64 |
| `WINDOWS_CERTIFICATE_PASSWORD` | Пароль PFX |

Без `TAURI_SIGNING_PRIVATE_KEY` релизный workflow падает: без подписи updater приложение не сможет безопасно обновляться. Без `WINDOWS_CERTIFICATE` сборка продолжается, но установщики остаются неподписанными; workflow пишет предупреждение в журнал и в описание черновика.

Сертификат можно получить у коммерческого CA (OV/EV code signing) или использовать Azure Trusted Signing; в workflow реализован импорт PFX. Закодируйте PFX в base64:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\certificate.pfx"))
```

### Проверка релиза

Перед публикацией черновика проверьте подписи и артефакты:

```powershell
Get-AuthenticodeSignature .\Rewind_1.0.0_x64_en-US.msi | Format-List Status, SignerCertificate, TimeStamperCertificate
Get-AuthenticodeSignature .\Rewind_1.0.0_x64-setup.exe | Format-List Status, SignerCertificate, TimeStamperCertificate
```

`Status` должен быть `Valid`, а `TimeStamperCertificate` — заполнен. В релизе должны быть `latest.json` с платформой `windows-x86_64`, подписью и непустыми `notes`, совпадающими с секцией changelog, а также `.sig` для MSI и NSIS. `SHA256SUMS.txt` позволяет сверить скачанные файлы.

## Ограничения подписи и обновления

- SmartScreen может предупреждать новую подпись, пока репутация издателя не накопится; подпись не убирает предупреждение мгновенно.
- Черновик релиза не виден `/releases/latest`, поэтому обновление появляется только после ручной публикации.
- Потеря приватного ключа updater или пароля делает невозможной установку новых версий поверх существующих; потребуется ручная установка.
- Автообновление поддерживается только для Windows x86_64; macOS и Linux вне рамок.
