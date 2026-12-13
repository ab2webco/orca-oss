import { useAppStore } from '@/store/index'
import { Label } from '../ui/label'
import { Switch } from '../ui/switch'
import { SearchableSetting } from './SearchableSetting'
import { translate } from '@/i18n/i18n'
import { NATIVE_CHAT_OPENED_PULL_REQUESTS_SETTING_SECTION_ID } from './chat/native-chat-opened-pull-requests-setting-target'
import { NATIVE_CHAT_TURN_DIFF_SETTING_SECTION_ID } from './chat/native-chat-turn-diff-setting-target'

// Why: the chat's Hide on these cards persists these two keys; this is where the person turns them back on.
// Why: our flat GlobalSettings lacks these two keys until it re-exports upstream's; the store persists them as is.
type ChatCardKeys = { nativeChatTurnDiffSummary?: boolean; nativeChatOpenedPullRequests?: boolean }

export function ChatCardsSetting(): React.JSX.Element {
  const settings = useAppStore((state) => state.settings)
  const updateStore = useAppStore((state) => state.updateSettings)
  const updateSettings = (patch: ChatCardKeys): Promise<void> =>
    updateStore(patch as Parameters<typeof updateStore>[0])
  const rows = [
    {
      id: NATIVE_CHAT_TURN_DIFF_SETTING_SECTION_ID,
      title: translate('settings.chat.turnDiffSummary.title', 'Chat file changes summary'),
      description: translate(
        'settings.chat.turnDiffSummary.description',
        'Show the files a chat changed after each turn.'
      ),
      checked: (settings as ChatCardKeys | null)?.nativeChatTurnDiffSummary !== false,
      write: (checked: boolean) => void updateSettings({ nativeChatTurnDiffSummary: checked })
    },
    {
      id: NATIVE_CHAT_OPENED_PULL_REQUESTS_SETTING_SECTION_ID,
      title: translate('settings.chat.openedPullRequests.title', 'Chat opened pull requests'),
      description: translate(
        'settings.chat.openedPullRequests.description',
        'Show a card when a chat opens a pull request.'
      ),
      checked: (settings as ChatCardKeys | null)?.nativeChatOpenedPullRequests !== false,
      write: (checked: boolean) => void updateSettings({ nativeChatOpenedPullRequests: checked })
    }
  ]
  return (
    <>
      {rows.map((row) => (
        <SearchableSetting
          key={row.id}
          id={row.id}
          title={row.title}
          description={row.description}
          keywords={['chat', 'card', 'hide']}
          className="flex max-w-none items-center justify-between gap-4 px-1 py-2"
        >
          <div className="space-y-0.5">
            <Label>{row.title}</Label>
            <p className="text-xs text-muted-foreground">{row.description}</p>
          </div>
          <Switch aria-label={row.title} checked={row.checked} onCheckedChange={row.write} />
        </SearchableSetting>
      ))}
    </>
  )
}
