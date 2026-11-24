import { parseUnifiedDiff } from '../lib/diff'

interface DiffViewProps {
  patch: string
}

export function DiffView({ patch }: DiffViewProps) {
  const lines = parseUnifiedDiff(patch)

  return (
    <div className="diff-view" data-testid="diff-view">
      {lines.map((line, index) => (
        <div key={index} className={`diff-line ${line.kind}`}>
          {line.text || '\u00a0'}
        </div>
      ))}
    </div>
  )
}
