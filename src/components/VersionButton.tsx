interface VersionButtonProps {
  version: string
  onClick: () => void
}

export function VersionButton({ version, onClick }: VersionButtonProps) {
  const label = `О программе, версия ${version}`
  return (
    <button
      type="button"
      className="version-button"
      onClick={onClick}
      aria-label={label}
      title={label}
      data-testid="app-version"
    >
      v{version}
    </button>
  )
}
