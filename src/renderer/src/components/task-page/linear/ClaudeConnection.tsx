import { useState } from 'react'
import { Info, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { taskProviderErrorMessage } from '@/lib/work-items/task-provider-error-copy'
import type { TaskSourceContext } from '#shared/work-items/task-source-context'
import { openLinearSettings } from '@/components/integrations/task-trackers/open-linear-settings'
import { appStoreActions } from '@/store/actions'

/** Offers the Linear MCP server already set up in Claude Code, in place of an API key. */
export function ClaudeLinearConnect({
  onConnected,
  className
}: {
  onConnected?: () => void
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const mountedRef = useMountedRef()
  const [connecting, setConnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleConnect = async (): Promise<void> => {
    setConnecting(true)
    setError(null)
    const result = await appStoreActions.connectLinear({ viaClaude: true })
    if (result.ok) {
      onConnected?.()
    }
    if (mountedRef.current) {
      setConnecting(false)
      setError(result.ok ? null : taskProviderErrorMessage(result))
    }
  }

  return (
    <div className={cn('mt-3 flex flex-col items-center gap-2', className)}>
      <Button variant="outline" disabled={connecting} onClick={() => void handleConnect()}>
        {connecting ? <LoaderCircle className="size-4 animate-spin" /> : null}
        {connecting
          ? t('taskProviders.linear.claudeConnecting', 'Checking Claude Code...')
          : t('taskProviders.linear.claudeConnect', 'Use Claude Code’s connection')}
      </Button>
      <p className="max-w-sm text-xs text-muted-foreground">
        {t(
          'taskProviders.linear.claudeConnectHint',
          'Uses the Linear MCP server set up in Claude Code, so no API key is needed. You can read issues, projects and views, and edit, comment on and create issues.'
        )}
      </p>
      {error ? (
        <p role="alert" className="max-w-sm text-xs text-destructive wrap-anywhere">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function ClaudeLinearNotice({
  workspace,
  newProjectRefused,
  sourceContext
}: {
  workspace: string
  newProjectRefused: boolean
  sourceContext: TaskSourceContext | null | undefined
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      <Info className="size-3.5 flex-none" />
      <span className="min-w-0">
        {newProjectRefused
          ? t(
              'taskProviders.linear.claudeSourceProjects',
              '{{workspace}}, through Claude Code. To create a project, use Linear or connect an API key.',
              { workspace }
            )
          : t('taskProviders.linear.claudeSource', '{{workspace}}, through Claude Code.', {
              workspace
            })}
      </span>
      <Button variant="link" size="inlineText" onClick={() => openLinearSettings(sourceContext)}>
        {t('taskProviders.linear.changeConnection', 'Change in Settings')}
      </Button>
    </div>
  )
}
