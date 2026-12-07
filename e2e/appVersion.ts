import { readFileSync } from 'node:fs'

/** Версия из package.json: e2e не должны хардкодить номер релиза. */
export const APP_VERSION = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string
  }
).version
