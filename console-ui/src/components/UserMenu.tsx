import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, Languages, LogOut, Monitor, Moon, Palette, RotateCcw, Sun, UserRound } from 'lucide-react'
import { useI18n } from '../i18n'
import { isLocale } from '../i18n/locale.mjs'
import { useTheme } from '../hooks/useTheme'
import type { ThemeMode } from '../theme'
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@zhin.js/console-ui'

/**
 * The top bar's account menu: full pill trigger (`UserRound` + username + `ChevronDown`),
 * 个人设置, 界面语言, 显示模式 (浅色 / 深色 / 跟随系统), 外观与配色… dialog trigger,
 * and 退出登录.
 */
export function UserMenu({ accountLabel, accountHref, onSignOut }: { accountLabel: string; accountHref?: string; onSignOut: () => void }) {
  const i18n = useI18n()
  const { locale, setLocale } = i18n
  const { theme, mode, setMode, resetTheme } = useTheme()
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const label = i18n.t('用户菜单：{0}', [accountLabel])
  const modes = [
    { id: 'light' as const, label: i18n.t('浅色'), icon: Sun },
    { id: 'dark' as const, label: i18n.t('深色'), icon: Moon },
    { id: 'system' as const, label: i18n.t('跟随系统'), icon: Monitor },
  ]
  return (
    <span className="console-user-menu">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="console-topnav-account console-user-menu-trigger inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-xs font-medium whitespace-nowrap text-foreground/85 hover:bg-muted/70 transition-colors cursor-pointer shrink-0"
            aria-label={label}
            data-tooltip={i18n.t('账号、语言与外观')}
          >
            <UserRound className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="console-user-menu-name hidden sm:inline max-w-[96px] truncate">{accountLabel}</span>
            <ChevronDown className="console-user-menu-chevron hidden sm:inline h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="console-user-menu-content">
          <DropdownMenuLabel className="console-user-menu-heading">
            <span>{i18n.t('当前身份')}</span>
            <strong>{accountLabel}</strong>
          </DropdownMenuLabel>
          {accountHref ? (
            <DropdownMenuItem asChild><Link to={accountHref}><UserRound aria-hidden="true" />{i18n.t('个人设置')}</Link></DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="console-user-menu-section">{i18n.t('界面语言')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={locale} onValueChange={value => { if (isLocale(value)) setLocale(value) }}>
            <DropdownMenuRadioItem value="zh-CN">{i18n.t('简体中文')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="en">English</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="console-user-menu-section">{i18n.t('显示模式')}</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={mode} onValueChange={value => setMode(value as ThemeMode)}>
            {modes.map(item => <DropdownMenuRadioItem key={item.id} value={item.id}><item.icon aria-hidden="true" />{item.label}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
          <DropdownMenuItem onSelect={() => { window.setTimeout(() => setAppearanceOpen(true), 0) }}>
            <Palette aria-hidden="true" />{i18n.t('外观与配色…')}
            <span className="console-user-menu-hint" aria-hidden="true">{theme === 'dark' ? <Moon /> : <Sun />}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="danger" onSelect={onSignOut} className="console-user-menu-signout"><LogOut aria-hidden="true" />{i18n.t('退出登录')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={appearanceOpen} onOpenChange={setAppearanceOpen}>
        <DialogContent className="console-dialog sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-primary" aria-hidden="true" />
              {i18n.t('外观与主题')}
            </DialogTitle>
            <DialogDescription>{i18n.t('立即预览，仅保存在当前浏览器。')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-1">
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-muted-foreground">{i18n.t('显示模式')}</legend>
              <div className="grid grid-cols-3 gap-2">
                {modes.map((item) => {
                  const active = mode === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setMode(item.id)}
                      className={cn(
                        'console-choice-card flex-col items-center justify-center gap-1.5 py-3 px-2 text-xs font-medium',
                        active && 'border-primary bg-primary/10 text-primary',
                      )}
                    >
                      <item.icon className="h-4 w-4" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                {i18n.t('界面语言')}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'zh-CN' as const, label: i18n.t('简体中文') },
                  { id: 'en' as const, label: 'English' },
                ].map((item) => {
                  const active = locale === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLocale(item.id)}
                      className={cn(
                        'console-choice-card items-center justify-between py-2.5 px-3 text-xs font-medium',
                        active && 'border-primary bg-primary/10 text-primary',
                      )}
                    >
                      <span>{item.label}</span>
                      {active ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
                    </button>
                  )
                })}
              </div>
            </fieldset>

            <div className="flex items-center justify-between pt-2 border-t border-border">
              <span className="text-xs text-muted-foreground">Fresh Airy Cyan-Teal</span>
              <Button type="button" variant="ghost" size="sm" onClick={resetTheme}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {i18n.t('恢复默认外观')}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </span>
  )
}

/** The first letter of the account. */
export function accountInitial(label: string): string {
  const first = Array.from(label.trim())[0]
  return first ? first.toLocaleUpperCase() : '?'
}
