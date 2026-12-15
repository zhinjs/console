import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('P0-3 & P2-3: AI Center subpages support embedded mode and ai-hub uses 2-tab UnderlineTabs without secondary sidebar or CSS header hack', () => {
  const aiHub = read('console-ui/src/pages/ai-hub.tsx')
  const oneScreen = read('console-ui/src/pages/inference/OneScreenConfig.tsx')
  assert.doesNotMatch(aiHub, /\[&_header\.console-page-header_h1\]:hidden/, 'legacy hidden h1 CSS hack must be removed')
  assert.doesNotMatch(aiHub, /<aside\b/, 'secondary sidebar must be removed from ai-hub.tsx')
  assert.match(aiHub, /<UnderlineTabs\b/, 'ai-hub uses UnderlineTabs top navigation')
  assert.match(aiHub, /<PersonalModelsPage embedded \/>/)
  assert.match(oneScreen, /<AmbientEngagementPage embedded compact/)
  assert.match(aiHub, /<SkillsAssistantPage embedded \/>/)
  assert.match(aiHub, /<TokenUsagePage embedded \/>/)
  assert.doesNotMatch(aiHub, /ring-1 ring-primary\/20/, 'no legacy sharp ring-1 active state')

  for (const file of [
    'console-ui/src/pages/personal-models.tsx',
    'console-ui/src/pages/ambient-engagement.tsx',
    'console-ui/src/pages/skills-assistant.tsx',
    'console-ui/src/pages/token-usage.tsx',
  ]) {
    const src = read(file)
    assert.match(src, /embedded = false/, `${file} accepts embedded prop`)
  }
})

test('P1-6 & P1-7: Dashboard Overview uses soft-card surfaces, DropdownMenu for ops, Banner for attention, and deep-links editHref', () => {
  const dashboard = read('console-ui/src/pages/dashboard.tsx')
  assert.doesNotMatch(dashboard, /#[0-9a-fA-F]{3,6}\b/, 'zero hardcoded hex colors in dashboard.tsx')
  assert.doesNotMatch(dashboard, /\brounded-2xl\b/, 'use --console-card-radius instead of rounded-2xl')
  assert.doesNotMatch(dashboard, /max-w-\[1260px\]/, 'use PageShell default width')
  assert.match(dashboard, /<DropdownMenu>[\s\S]*confirmRestart\(\)[\s\S]*confirmReinstall\(\)/, 'restart & reinstall live in DropdownMenu')
  assert.match(dashboard, /<Banner[\s\S]*tone="warn"[\s\S]*setAttentionDrawerOpen\(true\)/, 'attention items surface via soft Banner')
  assert.doesNotMatch(dashboard, /打开待处理事项/, 'mismatched square 待处理 header button is removed')
  assert.match(dashboard, /editHref=\{\`\$\{adapterHref\(endpoint\.adapter\)\}\?edit=\$\{encodeURIComponent\(endpoint\.name\)\}\`\}/, 'BotAccountCard deep-links ?edit=<endpoint.name>')
})

test('P1-8 & P2-4: Plugins Center switches inline to marketplace tab and uses borderless sunken surfaces in drawer', () => {
  const plugins = read('console-ui/src/pages/plugins.tsx')
  assert.match(plugins, /activeTab !== 'marketplace'[\s\S]*onClick=\{\(\) => setActiveTab\('marketplace'\)\}[\s\S]*安装插件/, '安装插件 switches to inline marketplace tab and hides when already on marketplace')
  assert.doesNotMatch(plugins, /border border-\[hsl\(var\(--console-line\)\)\] bg-\[hsl\(var\(--console-sunken\)/, 'drawer sunken summary block is borderless per ADR 0063 D36')
  assert.doesNotMatch(plugins, /border border-dashed border-border bg-card\/50/, 'drawer empty/loading config blocks use borderless sunken surface')
})

test('P1-9: System Settings uses PageShell and Left Directory Tree + Right Instant Form with persistent search', () => {
  const config = read('console-ui/src/pages/config.tsx')
  assert.doesNotMatch(config, /max-w-\[1280px\]/, 'config.tsx uses PageShell instead of hardcoded max-w-[1280px]')
  assert.match(config, /<PageShell>/, 'config.tsx wraps in PageShell')
  assert.match(config, /console-settings-tree-search/, 'search stays visible at the top of the directory tree while viewing any active setting entry')
  assert.match(config, /buildSettingsTree\(/, 'config.tsx builds the 2-level searchable configuration directory tree')
  assert.match(config, /useDeveloperMode\(/, 'config.tsx gates developer-only branches with useDeveloperMode')
  assert.doesNotMatch(config, /\['cyan',\s*'sky',\s*'emerald'/, 'forbidden cyan/sky/emerald rotation is removed')
})
