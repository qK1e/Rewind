import { ConfigError, loadConfig } from './config.js'
import { createShareServer } from './server.js'

async function main(): Promise<void> {
  let config
  try {
    config = loadConfig(process.env)
  } catch (cause) {
    const message = cause instanceof ConfigError ? cause.message : String(cause)
    process.stderr.write(`Некорректная конфигурация share-сервиса: ${message}\n`)
    process.exitCode = 1
    return
  }

  let app
  try {
    app = await createShareServer(config)
  } catch (cause) {
    process.stderr.write(`Не удалось инициализировать share-сервис: ${String(cause)}\n`)
    process.exitCode = 1
    return
  }

  app.server.on('error', (cause) => {
    process.stderr.write(`share-сервис остановлен: ${cause.message}\n`)
    process.exitCode = 1
  })

  app.server.listen(config.port, config.host, () => {
    process.stdout.write(
      `share-сервис слушает http://${config.host}:${config.port}, данные: ${config.dataDir}\n`,
    )
  })

  let shuttingDown = false
  const shutdown = (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    process.stdout.write(`получен ${signal}, останавливаю share-сервис\n`)
    void app.close().finally(() => process.exit(0))
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

void main()
