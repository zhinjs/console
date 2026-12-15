import { useState } from 'react'
import { Smile } from 'lucide-react'
import { Button, cn, Popover, PopoverContent, PopoverTrigger } from '@zhin.js/console-ui'
import { useI18n } from '../../i18n'

const UNICODE_EMOJIS = [
  '😀', '😂', '😅', '😊', '😍', '🤔',
  '👍', '👏', '🎉', '❤️', '🔥', '✨',
  '🙏', '😭', '😎', '🤝', '👀', '💯',
  '🚀', '✅', '⚡', '💡', '📌', '🫡',
] as const

const QQ_FACES: ReadonlyArray<{ id: number; label: string }> = [
  { id: 14, label: '微笑' },
  { id: 1, label: '撇嘴' },
  { id: 2, label: '色' },
  { id: 5, label: '得意' },
  { id: 9, label: '大哭' },
  { id: 13, label: '呲牙' },
  { id: 20, label: '偷笑' },
  { id: 21, label: '可爱' },
  { id: 32, label: '疑问' },
  { id: 66, label: '爱心' },
  { id: 76, label: '赞' },
  { id: 178, label: '斜眼笑' },
  { id: 182, label: '笑哭' },
  { id: 277, label: '汪汪' },
  { id: 318, label: '崇拜' },
  { id: 319, label: '比心' },
]

export function ComposerEmojiPicker({
  disabled = false,
  onSelect,
}: {
  disabled?: boolean
  onSelect: (token: string) => void
}) {
  const i18n = useI18n()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'emoji' | 'face'>('emoji')

  const pick = (token: string) => {
    onSelect(token)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="im-tool-button h-8 px-2 text-xs"
          disabled={disabled}
          title={i18n.t("选择表情")}
          aria-label={i18n.t("表情")}
        >
          <Smile className="w-3.5 h-3.5 mr-1" />
          <span className="im-tool-label">{i18n.t("表情")}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="im-emoji-popover">
        <div className="im-emoji-tabs" role="tablist" aria-label={i18n.t("表情分类")}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'emoji'}
            className={cn('im-emoji-tab', tab === 'emoji' && 'is-active')}
            onClick={() => setTab('emoji')}
          >
            {i18n.t("常用 Emoji")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'face'}
            className={cn('im-emoji-tab', tab === 'face' && 'is-active')}
            onClick={() => setTab('face')}
          >
            {i18n.t("QQ 表情")}
          </button>
        </div>
        {tab === 'emoji' ? (
          <div className="im-emoji-grid">
            {UNICODE_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="im-emoji-item"
                aria-label={emoji}
                onClick={() => pick(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : (
          <div className="im-emoji-grid">
            {QQ_FACES.map((face) => (
              <button
                key={face.id}
                type="button"
                className="im-emoji-item"
                title={`${face.label} [face:${face.id}]`}
                aria-label={face.label}
                onClick={() => pick(`[face:${face.id}]`)}
              >
                <img
                  src={`https://face.viki.moe/apng/${face.id}.png`}
                  alt={face.label}
                  className="im-emoji-face-img"
                  referrerPolicy="no-referrer"
                />
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
