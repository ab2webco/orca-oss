import { GitCompareArrows, Eye, ShieldAlert, ListChecks } from 'lucide-react'
import { getFileTypeIcon } from '@/lib/file-type-icons'
import type { OpenFile } from '../../store/slices/editor'

/** An editor tab's leading icon: its mode's (conflict, checks, diff, preview), else its file type's. */
export function EditorFileTabModeIcon({
  file,
  isActive
}: {
  file: Pick<OpenFile, 'filePath' | 'mode'>
  isActive: boolean
}): React.JSX.Element {
  const tone = isActive ? 'text-foreground' : 'text-muted-foreground'
  if (file.mode === 'conflict-review') {
    return (
      <ShieldAlert
        className={`w-3 h-3 mr-1 shrink-0 ${isActive ? 'text-orange-400' : 'text-orange-400/70'}`}
      />
    )
  }
  if (file.mode === 'check-details') {
    return <ListChecks className={`w-3 h-3 mr-1 shrink-0 ${tone}`} />
  }
  if (file.mode === 'diff') {
    return <GitCompareArrows className={`w-3 h-3 mr-1 shrink-0 ${tone}`} />
  }
  if (file.mode === 'markdown-preview') {
    return <Eye className={`w-3.5 h-3.5 mr-1.5 shrink-0 ${tone}`} />
  }
  const FileIcon = getFileTypeIcon(file.filePath)
  return <FileIcon className={`w-3 h-3 mr-1 shrink-0 ${tone}`} />
}
