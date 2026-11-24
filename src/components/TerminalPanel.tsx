import { useEffect, useRef } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { revealText } from '../core/engine/typing'

interface TerminalPanelProps {
  command: string | null
  workdir?: string
  output: string | null
  fraction: number
  isError: boolean
}

export function TerminalPanel({
  command,
  workdir,
  output,
  fraction,
  isError,
}: TerminalPanelProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const headerRef = useRef('')
  const writtenRef = useRef(0)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const terminal = new Terminal({
      convertEol: true,
      disableStdin: true,
      cursorBlink: true,
      cursorStyle: 'block',
      fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, 'Courier New', monospace",
      fontSize: 12,
      scrollback: 5000,
      theme: {
        background: '#090c11',
        foreground: '#c9d1d9',
        cursor: '#58a6ff',
        selectionBackground: 'rgba(31, 111, 235, 0.33)',
        green: '#3fb950',
        red: '#f85149',
        yellow: '#d29922',
        brightGreen: '#3fb950',
      },
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(host)
    try {
      fit.fit()
    } catch {
      /* container is not laid out yet */
    }
    terminalRef.current = terminal

    const observer = new ResizeObserver(() => {
      try {
        fit.fit()
      } catch {
        /* ignore transient layout errors */
      }
    })
    observer.observe(host)

    return () => {
      observer.disconnect()
      terminal.dispose()
      host.replaceChildren()
      terminalRef.current = null
      headerRef.current = ''
      writtenRef.current = 0
    }
  }, [])

  useEffect(() => {
    const terminal = terminalRef.current
    if (!terminal) return

    const headerKey = `${workdir ?? ''}|${command ?? ''}`
    const header =
      command && workdir
        ? `\x1b[90m${workdir}\x1b[0m\r\n\x1b[32m$\x1b[0m ${command}\r\n`
        : command
          ? `\x1b[32m$\x1b[0m ${command}\r\n`
          : ''

    if (headerKey !== headerRef.current) {
      terminal.reset()
      headerRef.current = headerKey
      writtenRef.current = 0
      if (header) terminal.write(header)
    }

    const revealed = command && output ? revealText(output, fraction) : ''

    if (revealed.length < writtenRef.current) {
      terminal.reset()
      terminal.write(header)
      writtenRef.current = 0
    }

    if (revealed.length > writtenRef.current) {
      terminal.write(revealed.slice(writtenRef.current))
      writtenRef.current = revealed.length
    }
  }, [command, workdir, output, fraction])

  return (
    <div className="terminal">
      <div className="panel-title">
        Терминал
        {isError ? <span className="badge warn">exit ≠ 0</span> : null}
      </div>
      <div className="term-shell">
        <div className={`term-host${command ? '' : ' is-hidden'}`} ref={hostRef} />
        {command ? null : (
          <p className="empty-hint term-empty">Команды ещё не запускались.</p>
        )}
      </div>
    </div>
  )
}
