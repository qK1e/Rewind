import { expect, test, type Page } from '@playwright/test'

// Команда длиннее ширины карточки: раньше она обрезалась до ellipsis,
// а полный текст был доступен только в title.
const LONG_COMMAND =
  'git log --oneline --decorate --graph -n 50 -- src/components/BlockContent.tsx src/App.css src/lib/toolInfo.ts src/core/model.ts'

function sessionWithLongCommand(): string {
  return JSON.stringify({
    version: 1,
    id: 'long-command',
    source: 'generic',
    title: 'Длинная команда',
    events: [
      { kind: 'user_message', id: 'e1', ts: 1_700_000_000_000, text: 'Запусти длинную команду' },
      {
        kind: 'tool',
        id: 'e2',
        ts: 1_700_000_001_000,
        callId: 'call-long',
        tool: { name: 'bash', command: LONG_COMMAND },
        status: 'completed',
        output: 'ok',
      },
      { kind: 'assistant_message', id: 'e3', ts: 1_700_000_002_000, text: 'Готово' },
    ],
  })
}

async function dropFile(page: Page, name: string, content: string) {
  const dataTransfer = await page.evaluateHandle(
    (file: { name: string; content: string }) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([file.content], file.name, { type: 'application/json' }))
      return transfer
    },
    { name, content },
  )
  await page.dispatchEvent('body', 'dragenter', { dataTransfer })
  await page.dispatchEvent('body', 'dragover', { dataTransfer })
  await page.dispatchEvent('body', 'drop', { dataTransfer })
  await dataTransfer.dispose()
}

test('показывает длинную команду tool-вызова целиком без наведения', async ({ page }) => {
  await page.goto('/')
  await dropFile(page, 'long-command.json', sessionWithLongCommand())
  await expect(page.getByTestId('session-title')).toHaveText('Длинная команда')

  const target = page.locator('.tool-card .tool-target').first()
  await expect(target).toBeVisible({ timeout: 15_000 })

  // Команда видна целиком без hover и раскрытия блока.
  await expect(target).toHaveText(LONG_COMMAND)

  // Кнопка копирования — иконочная, в шапке карточки, а не в строке команды.
  const copyButton = page.locator('.tool-card .tool-head [data-testid="tool-copy"]')
  await expect(copyButton).toBeVisible()
  await expect(copyButton).toHaveAttribute('aria-label', 'Скопировать команду')

  const metrics = await target.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      whiteSpace: style.whiteSpace,
      textOverflow: style.textOverflow,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      lineHeight: Number.parseFloat(style.lineHeight),
      height: element.getBoundingClientRect().height,
    }
  })

  // Никакого усечения по горизонтали: текст переносится, карточка не растёт вбок.
  expect(metrics.whiteSpace).toBe('pre-wrap')
  expect(metrics.textOverflow).not.toBe('ellipsis')
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1)

  // Длинная команда занимает больше одной строки.
  if (Number.isFinite(metrics.lineHeight) && metrics.lineHeight > 0) {
    expect(metrics.height).toBeGreaterThan(metrics.lineHeight)
  }
})
