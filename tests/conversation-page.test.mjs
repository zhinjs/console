import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { localeModule, isLocaleImport } from './locale-fixture.mjs'
import * as personalModels from '../console-ui/src/pages/personal-session-model.mjs'
import * as httpPermission from '../console-ui/src/utils/http-permission.mjs'
import * as sessionsDescription from '../console-ui/src/pages/agent-sessions-description.mjs'
import * as accessModel from '../console-ui/src/pages/access/access-model.mjs'
import { readRecentSessions, recentSessionInScope, recentSessionsPending, sessionsNeedingGroupNames, summarizeRecentSessions, withGroupNames } from '../console-ui/src/pages/agent-session-recent.mjs'
import * as recordsModel from '../console-ui/src/pages/scope/records-model.mjs'
import * as scopeTree from '../console-ui/src/scope/scope-tree.mjs'
import * as scopeFilter from '../console-ui/src/pages/insights/scope-filter.mjs'
import * as sessionLabels from '../console-ui/src/utils/session-label.mjs'
import * as consoleProtocol from '@zhin.js/console'
import * as featureDisabled from '../console-ui/src/utils/feature-disabled.mjs'
import * as consoleRoutes from '../console-ui/src/console-routes.mjs'

const require = createRequire(import.meta.url)
const options = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
function compile(source, mocks = {}) {
  const module = { exports: {} }, code = ts.transpileModule(source, { compilerOptions: options }).outputText
  new Function('require', 'exports', 'module', code)(name => isLocaleImport(name) ? localeModule : Object.hasOwn(mocks, name) ? mocks[name] : name.endsWith('.css') ? {} : require(name), module.exports, module)
  return module.exports
}
const source = await readFile(new URL('../console-ui/src/pages/agent-sessions.tsx', import.meta.url), 'utf8')
const sessions = compile(await readFile(new URL('../console-ui/src/utils/agent-session.ts', import.meta.url), 'utf8'), { '../pages/personal-session-model.mjs': personalModels, './session-label.mjs': sessionLabels, '@zhin.js/console': consoleProtocol })
const elements = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(elements)] : []
// Radix Dialog does not mount its content while closed.
const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? node.type === 'Dialog' && !node.props.open ? '' : [node.props?.children].flat(Infinity).map(text).join('') : ''
const settle = () => new Promise(resolve => setImmediate(resolve))
function fixture(initialKey = 'icqq:bot:group:room', granted = null, traceState = {}) {
  const slots = [], calls = [], traceReads = []; let cursor = 0, effects = [], scope = 'scope-a', params = new URLSearchParams({ sessionKey: initialKey }), tree
  const same = (a,b) => a && a.length === b.length && a.every((value,index) => Object.is(value,b[index]))
  const hooks = {
    useState(initial) { const index=cursor++; if (!(index in slots)) slots[index]=typeof initial==='function'?initial():initial; return [slots[index], value=>{ slots[index]=typeof value==='function'?value(slots[index]):value }] },
    useRef(initial) { const index=cursor++; return slots[index]??(slots[index]={current:initial}) },
    useCallback(fn,deps) { const index=cursor++; if (!same(slots[index]?.deps,deps)) slots[index]={fn,deps}; return slots[index].fn },
    useEffect(fn,deps) { const index=cursor++; if (!same(slots[index]?.deps,deps)) { slots[index]?.cleanup?.(); slots[index]={deps}; effects.push(()=>{slots[index].cleanup=fn()}) } },
  }
  const ui = Object.fromEntries(['Dialog','DialogContent','DialogHeader','DialogFooter','DialogTitle','DialogDescription','DialogClose','DropdownMenu','DropdownMenuContent','DropdownMenuItem','DropdownMenuTrigger'].map(name=>[name,name]))
  const module = compile(source, {
    react: hooks,
    './personal-session-model.mjs': personalModels,
    './PersonalSessionPanel': { PersonalSessionPanel: 'personal-session-panel' },
    'react-router-dom': { Link: 'a', useSearchParams: () => [params, next=>{params=typeof next==='function'?next(params):next}] },
    './scope/records-model.mjs': recordsModel, '../scope/scope-tree.mjs': scopeTree, './insights/scope-filter.mjs': scopeFilter,
    '../utils/agent-session': sessions, '../utils/session-label.mjs': sessionLabels,
    '../utils/agent-session-history': {loadAgentSessionHistory:()=>[],pushAgentSessionHistory:key=>[key]},
    '../utils/useInboxCacheScope':{useInboxCacheScope:()=>scope},
    '../hooks/useDeveloperMode':{useDeveloperMode:()=>[false,()=>{}]},
    '../utils/inbox-cache':{isInboxCacheScopeActive:expected=>expected===scope},
    '../utils/auth':{apiFetch:(url,init={})=>new Promise(resolve=>calls.push({url,init,resolve}))},
    '@zhin.js/ui': { cn:(...parts)=>parts.filter(Boolean).join(' '), PageHeader:'page-header', ErrorAlert:'error-alert', SelectField:'select-field', EmptyState:'empty-state', Alert:'alert', AlertDescription:'alert-description', Badge:'badge', Button:'button', Skeleton:'skeleton', Tabs:'tabs', TabsList:'tabs-list', TabsTrigger:'tabs-trigger', TabsContent:'tabs-content', ...(ui), StatCard:'stat-card', StatGrid:'stat-grid' }, '../components/AgentSessionPicker':{AgentSessionPicker:'session-picker'}, '../components/StatusState':{StatusState:'status-state'},
    './SessionMessageDetails':{SessionMessageDetails:'message-details'}, './ConversationHistory':{ConversationHistory:'conversation-history'},
    './ConversationTrace':{ConversationTrace:'conversation-trace'}, './useConversationTraces':{useConversationTraces:(...args)=>{ traceReads.push(args); return {turns:[],loading:false,error:null,refresh(){},...traceState} }},
    '@zhin.js/client':{cn:(...parts)=>parts.filter(Boolean).join(' ')}, '../contracts/zhin-console':{CONSOLE_REST:{AGENT_SESSIONS:'/api/agent/sessions'}}, '../utils/feature-disabled.mjs': featureDisabled, '../console-routes.mjs': consoleRoutes,
    '../utils/console-access.mjs':{hasConsolePermission:name=>!granted||granted.has(name)}, '../utils/http-permission.mjs':httpPermission, './agent-sessions-description.mjs':sessionsDescription, './access/access-model.mjs':accessModel, './agent-session-recent.mjs':{readRecentSessions,recentSessionInScope,recentSessionsPending,summarizeRecentSessions,sessionsNeedingGroupNames,withGroupNames}, './AmbientGroupPicker':{useAmbientGroupCatalog:()=>({loading:false,error:null,catalog:null,retry(){}})}, './ambient-group-picker-model.mjs':{groupNamesFromCatalog:()=>new Map()}, })
  const f = {calls,traceReads,render(){cursor=0;tree=module.default(); const run=effects;effects=[];run.forEach(fn=>fn());return tree},get tree(){return tree},setScope(value){scope=value},navigate(key){params=new URLSearchParams({sessionKey:key})},setParams(value){params=new URLSearchParams(value)},close(){slots.forEach(slot=>slot?.cleanup?.())}}
  f.render();return f
}
const find=(f,type)=>elements(f.tree).find(node=>node.type===type)
const answerTree=(call,key='icqq:bot:group:room')=>call.resolve({status:200,ok:true,json:async()=>({success:true,data:{sessionKey:key,sessionId:'sid',activeLeafMessageId:null,points:[{index:1,messageId:7,preview:'FULL BRANCH PREVIEW',parentMessageId:null,activePath:true}]}})})

test('default history reads the physical conversation without loading Agent branch data',()=>{
  const f=fixture();f.render()
  assert.equal(find(f,'tabs').props.value,'conversation')
  assert.equal(find(f,'conversation-history').props.sessionKey,'icqq:bot:group:room')
  assert.equal(find(f,'conversation-history').props.connectionScope,'scope-a')
  assert.ok(!f.calls.some(call=>call.url.endsWith('/tree')||call.init.method==='POST'))
  f.close()
})

test('reading branch details has no write action; only the separate confirmed button switches the branch',async()=>{
  const f=fixture(); find(f,'tabs').props.onValueChange('branches');f.render()
  const call=f.calls.find(call=>call.url.endsWith('/tree'));assert.ok(call);answerTree(call);await settle();f.render()
  const preview=elements(f.tree).find(node=>node.type==='p'&&text(node)==='FULL BRANCH PREVIEW')
  assert.ok(preview);assert.equal(preview.props.onClick,undefined)
  assert.equal(find(f,'Dialog').props.open,false)
  const continueButton=elements(f.tree).find(node=>node.type==='button'&&text(node)==='从这里继续')
  assert.ok(continueButton);continueButton.props.onClick();f.render()
  assert.equal(find(f,'Dialog').props.open,true)
  assert.ok(!f.calls.some(call=>call.init.method==='POST'))
  const confirm=elements(f.tree).find(node=>node.type==='button'&&text(node)==='确认切换')
  confirm.props.onClick();assert.equal(f.calls.filter(call=>call.init.method==='POST').length,1)
  assert.deepEqual(JSON.parse(f.calls.at(-1).init.body),{messageId:7});f.close()
})

test('selecting another conversation retains the complete URL key and clears old branch context',()=>{
  const f=fixture();const picker=find(f,'session-picker'), key='icqq:bot:channel:room:literal%2Fid'
  picker.props.onChange(key);picker.props.onLoad(key);f.render();f.render()
  assert.equal(find(f,'conversation-history').props.sessionKey,key)
  assert.equal(find(f,'Dialog').props.open,false)
  assert.ok(!f.calls.some(call=>call.init.method==='POST'));f.close()
})

test('Host or credential change invalidates pending branch data before it can reach the current view',async()=>{
  const f=fixture();find(f,'tabs').props.onValueChange('branches');f.render()
  const old=f.calls.find(call=>call.url.endsWith('/tree'));f.setScope('scope-b');f.render();f.render()
  answerTree(old);await settle();f.render()
  assert.ok(!text(f.tree).includes('FULL BRANCH PREVIEW'))
  assert.equal(find(f,'conversation-history').props.connectionScope,'scope-b');f.close()
})

test('recent directories belong to the producing connection even before reset effects run', async()=>{
  const f=fixture(), recent=f.calls.find(call=>call.url.endsWith('/trace-archive/sessions'))
  recent.resolve({ok:true,json:async()=>({success:true,data:[{session_key:'icqq:bot:group:A-PRIVATE-DIRECTORY',turns:3,last_started_at:1,last_status:'completed'}]})})
  await settle();f.render();assert.equal(find(f,'session-picker').props.recent.length,1)
  f.setScope('scope-b');f.render()
  assert.equal(find(f,'session-picker').props.recent,null)
  f.close()
})

test('direct URL navigation cannot render a previous conversation branch or its open confirmation',async()=>{
  const f=fixture();find(f,'tabs').props.onValueChange('branches');f.render()
  answerTree(f.calls.find(call=>call.url.endsWith('/tree')));await settle();f.render()
  const action=elements(f.tree).find(node=>node.type==='button'&&text(node)==='从这里继续')
  action.props.onClick();f.render();assert.equal(find(f,'Dialog').props.open,true)
  f.navigate('icqq:bot:group:another-room');f.render()
  assert.ok(!text(f.tree).includes('FULL BRANCH PREVIEW'))
  assert.equal(find(f,'Dialog').props.open,false)
  assert.equal(find(f,'conversation-history').props.sessionKey,'icqq:bot:group:another-room')
  assert.ok(!f.calls.some(call=>call.init.method==='POST'));f.close()
})

test('invalid URL identities show a plain user-friendly error without requesting either history source',()=>{
  const f=fixture();f.navigate('invalid-key');f.render();f.render()
  assert.equal(find(f,'error-alert').props.error,'无法识别这个会话地址，请从左侧列表重新选择')
  assert.doesNotMatch(find(f,'error-alert').props.error,/sessionKey|platform:endpointId/)
  assert.equal(find(f,'conversation-history'),undefined)
  assert.ok(!f.calls.some(call=>call.url.endsWith('/tree')||call.init.method==='POST'));f.close()
})

test('branch errors belong to their producing Host and URL before reset effects run',async()=>{
  for (const change of ['scope','url']) {
    const f=fixture();find(f,'tabs').props.onValueChange('branches');f.render()
    const request=f.calls.find(call=>call.url.endsWith('/tree'))
    request.resolve({status:404,ok:false,json:async()=>({success:false,error:'PRIVATE_A_ERROR'})})
    await settle();f.render();assert.equal(find(f,'error-alert').props.error,'PRIVATE_A_ERROR')
    if (change==='scope') f.setScope('scope-b'); else f.navigate('icqq:bot:group:room-b')
    f.render();assert.equal(find(f,'error-alert'),undefined);f.close()
  }
})

test('Trace reuses the mounted history resolver, rejects ambiguity, and clears canonical scope on URL change',()=>{
  const f=fixture(), conversation={endpoint:{adapter:'root/icqq',id:'canonical'},kind:'group',id:'room'}
  assert.equal(f.traceReads.at(-1)[2],undefined)
  const history=find(f,'conversation-history')
  const panel=elements(f.tree).find(node=>node.type==='tabs-content'&&node.props.value==='conversation')
  assert.equal(panel.props.forceMount,true)
  history.props.onConversation(conversation);f.render();assert.equal(f.traceReads.at(-1)[2],conversation)
  history.props.onOpenTrace('turn-a');f.render();assert.equal(find(f,'tabs').props.value,'trace')
  assert.equal(find(f,'conversation-trace').props.selectedTurn,'turn-a')
  let retries=0
  find(f,'conversation-history').props.onConversation(undefined,'AMBIGUOUS',()=>retries++);f.render()
  assert.equal(f.traceReads.at(-1)[2],undefined)
  assert.equal(find(f,'conversation-trace').props.error,'AMBIGUOUS')
  find(f,'conversation-trace').props.refresh();assert.equal(retries,1)
  f.navigate('icqq:bot:group:another-room');f.render()
  assert.equal(f.traceReads.at(-1)[2],undefined)
  assert.equal(find(f,'conversation-trace').props.selectedTurn,'')
  f.close()
})


test('personal model management is additive: existing exact-session read tabs remain independent of binding', async () => {
  const key = `personal-session:v1:${'a'.repeat(64)}`
  const f = fixture(key); f.render()
  assert.equal(find(f, 'personal-session-panel').props.sessionKey, key)
  assert.equal(find(f, 'conversation-history'), undefined)
  assert.ok(find(f, 'conversation-trace'))
  assert.ok(find(f, 'tabs'))
  assert.equal(f.calls.length, 0)
  assert.equal(f.traceReads.at(-1)[0], key)
  find(f, 'tabs').props.onValueChange('branches'); f.render()
  const request = f.calls.find(call => call.url.endsWith('/tree'))
  assert.ok(request); assert.ok(request.url.includes(encodeURIComponent(key)))
  answerTree(request, key); await settle(); f.render()
  assert.equal(find(f, 'message-details').props.sessionKey, key)
  assert.ok(!f.calls.some(call => call.url.includes('/trace-archive/sessions') || call.url.includes('/conversations/history')))
  f.close()
})


test('a personal tree denied by the existing full guard renders no branch messages and triggers no write', async () => {
  const key = `personal-session:v1:${'b'.repeat(64)}`
  const f = fixture(key); find(f, 'tabs').props.onValueChange('branches'); f.render()
  const request = f.calls.find(call => call.url.endsWith('/tree'))
  assert.ok(request)
  request.resolve({ status: 403, ok: false, json: async () => ({ success: false, error: 'full required' }) })
  await settle(); f.render()
  assert.equal(find(f, 'message-details'), undefined)
  assert.ok(!text(f.tree).includes('FULL BRANCH PREVIEW'))
  assert.ok(!f.calls.some(call => call.init.method === 'POST'))
  f.close()
})


test('already-authorized recent personal sessions stay visible without querying an all-session directory from a personal page', async () => {
  const key = `personal-session:v1:${'d'.repeat(64)}`
  const f = fixture()
  f.calls.find(call => call.url.endsWith('/trace-archive/sessions')).resolve({ ok: true, json: async () => ({ success: true,
    data: [{ session_key: key, turns: 1, last_started_at: 1, last_status: 'completed' }] }) })
  await settle(); f.render()
  assert.equal(find(f, 'session-picker').props.recent[0].sessionKey, key)
  f.navigate(key); f.render()
  assert.equal(find(f, 'session-picker').props.recent[0].sessionKey, key)
  assert.equal(f.calls.filter(call => call.url.endsWith('/trace-archive/sessions')).length, 1)
  f.setScope('scope-b'); f.render()
  assert.equal(find(f, 'session-picker').props.recent, null)
  f.close()
})


// zhinjs/zhin#1250 disabled-feature-as-read-failure: the recent list is the Agent's trace archive. Without
// the Agent the Host answers 503 「未安装 @zhin.js/agent，无法读取 trace」 (older 「Agent Runtime 尚未就绪」):
// the page says the AI agent is not set up and where to set it up, not 「最近会话未能读取」.
test('chat history without an Agent says the recent list needs the AI agent, not that it failed to read', async () => {
  for (const error of ['未安装 @zhin.js/agent，无法读取 trace', 'Agent Runtime 尚未就绪']) {
    const f = fixture()
    f.calls.find(call => call.url.endsWith('/trace-archive/sessions')).resolve({ ok: false, status: 503, json: async () => ({ success: false, error }) })
    await settle(); f.render()
    const page = text(f.tree)
    assert.match(page, /最近会话需要 AI 智能体（@zhin\.js\/agent）/, error)
    assert.match(page, /下面只显示本机历史/)
    assert.doesNotMatch(page, /最近会话未能读取/, error)
    assert.ok(elements(f.tree).some(node => node.type === 'a' && node.props.to === '/features/ai'), 'links to AI setup')
    assert.ok(!elements(f.tree).some(node => node.type === 'stat-card'), 'compact header without stat-cards')
    f.close()
  }
})

test('chat history keeps 「最近会话未能读取」 for real failures (permission, other 503, unreadable reply, network)', async () => {
  const replies = [
    { ok: false, status: 403, json: async () => ({ success: false, error: 'Agent Runtime 尚未就绪' }) },
    { ok: false, status: 503, json: async () => ({ success: false, code: 'instance_unavailable', error: 'The Zhin instance is not running' }) },
    { ok: false, status: 500, json: async () => { throw new SyntaxError('not json') } },
  ]
  for (const reply of [...replies, null]) {
    const f = fixture()
    const call = f.calls.find(call => call.url.endsWith('/trace-archive/sessions'))
    if (reply) call.resolve(reply)
    else call.resolve(Promise.reject(new TypeError('Failed to fetch')))
    await settle(); await settle(); f.render()
    const page = text(f.tree)
    assert.match(page, /最近会话未能读取，仅显示本机历史。/, String(reply?.status ?? 'network'))
    assert.doesNotMatch(page, /需要 AI 智能体/)
    f.close()
  }
})

test('personal sessions open on the trace tab and explain, without an error, that the conversation is not shown here (it is not lost)', () => {
  const key = `personal-session:v1:${'e'.repeat(64)}`
  const f = fixture(key); f.render()
  assert.equal(find(f, 'tabs').props.value, 'trace')
  assert.ok(find(f, 'conversation-trace'))
  const panel = elements(f.tree).find(node => node.type === 'tabs-content' && node.props.value === 'conversation')
  assert.equal(elements(panel).find(node => node.type === 'error-alert'), undefined)
  assert.ok(!text(f.tree).includes('聊天记录暂不可用'))
  assert.equal(elements(panel).find(node => node.type === 'empty-state'), undefined, 'nothing is drawn behind the trace tab')
  find(f, 'tabs').props.onValueChange('conversation'); f.render()
  const opened = elements(f.tree).find(node => node.type === 'tabs-content' && node.props.value === 'conversation')
  const notice = elements(opened).find(node => node.type === 'empty-state')
  assert.ok(notice, 'the conversation tab carries a neutral notice')
  assert.equal(notice.props.title, '没找到这个会话对应的聊天')
  assert.match(notice.props.description, /没有写明它来自哪段聊天/)
  assert.match(notice.props.description, /仍在原来的聊天里/)
  assert.match(notice.props.description, /平台或沙盒/)
  assert.doesNotMatch(`${notice.props.title}${notice.props.description}`, /没有聊天记录|不保存聊天记录/, 'the chat is kept: never claim it is not')
  assert.match(notice.props.description, /执行过程/)
  // 查看执行过程 is the EmptyState's one action (console-ui 1.1).
  const toTrace = notice.props.action
  assert.equal(toTrace.label, '查看执行过程')
  find(f, 'tabs').props.onValueChange('conversation'); f.render()
  assert.equal(find(f, 'tabs').props.value, 'conversation')
  toTrace.onSelect(); f.render()
  assert.equal(find(f, 'tabs').props.value, 'trace')
  f.close()
})

test('a tab chosen for a group conversation does not carry the conversation tab into a personal session', () => {
  const f = fixture(); assert.equal(find(f, 'tabs').props.value, 'conversation')
  find(f, 'tabs').props.onValueChange('conversation'); f.render()
  f.navigate(`personal-session:v1:${'f'.repeat(64)}`); f.render()
  assert.equal(find(f, 'tabs').props.value, 'trace')
  f.navigate('icqq:bot:group:room'); f.render()
  assert.equal(find(f, 'tabs').props.value, 'conversation')
  f.close()
})

test('scene-task and schedule sessions are listed, selectable by URL, open on the trace tab, and say truthfully why the conversation is not shown', async () => {
  const scene = `scene-task:v1:${'9f8e7d6c'.repeat(8)}`
  const f = fixture()
  f.calls.find(call => call.url.endsWith('/trace-archive/sessions')).resolve({ ok: true, json: async () => ({ success: true, data: [
    { session_key: scene, turns: 2, last_started_at: 2, last_status: 'completed' },
    { session_key: 'schedule:job-daily', turns: 1, last_started_at: 1, last_status: 'completed' },
  ] }) })
  await settle(); f.render()
  assert.deepEqual(find(f, 'session-picker').props.recent.map(row => row.sessionKey), [scene, 'schedule:job-daily'])
  assert.match(text(find(f, 'page-header').props.actions), /2 会话 · 3 轮/)
  for (const [key, title, copy] of [
    [scene, '没找到这个会话对应的聊天', /没有写明它来自哪段聊天.*平台或沙盒查看.*执行过程/],
    ['schedule:job-daily', '这里不显示定时任务的对话', /定时任务按计划运行.*执行过程/],
  ]) {
    find(f, 'session-picker').props.onLoad(key); f.render(); f.render()
    assert.equal(find(f, 'tabs').props.value, 'trace', key)
    assert.ok(find(f, 'conversation-trace'))
    assert.ok(f.traceReads.some(args => args[0] === key), 'turns are read by the key')
    assert.equal(find(f, 'conversation-history'), undefined, 'no conversation read for a key without an address')
    find(f, 'tabs').props.onValueChange('conversation'); f.render()
    const panel = elements(f.tree).find(node => node.type === 'tabs-content' && node.props.value === 'conversation')
    const notice = elements(panel).find(node => node.type === 'empty-state')
    assert.equal(notice.props.title, title)
    assert.match(notice.props.description, copy)
    assert.equal(notice.props.action.label, '查看执行过程')
    assert.equal(elements(panel).find(node => node.type === 'error-alert'), undefined)
    assert.equal(find(f, 'personal-session-panel'), undefined)
  }
  f.close()
})

test('scheduled and personal sessions always open directly on 「执行过程」 even after manually viewing 「对话」 on another key-only session', () => {
  const f = fixture('schedule:job-a'); f.render()
  assert.equal(find(f, 'tabs').props.value, 'trace')
  find(f, 'tabs').props.onValueChange('conversation'); f.render()
  assert.equal(find(f, 'tabs').props.value, 'conversation')
  f.navigate('schedule:job-b'); f.render()
  assert.equal(find(f, 'tabs').props.value, 'trace', 'another scheduled job lands directly on trace')
  f.navigate(`personal-session:v1:${'c'.repeat(64)}`); f.render()
  assert.equal(find(f, 'tabs').props.value, 'trace', 'personal session lands directly on trace')
  f.close()
})

test('primary tabs show 「对话」 and 「执行过程」 only; 「回溯对话」 opens from the overflow menu without raw msg #N jargon', async () => {
  const f = fixture(); f.render()
  const triggers = () => elements(f.tree).filter(node => node.type === 'tabs-trigger').map(node => text(node))
  assert.deepEqual(triggers(), ['对话', '执行过程'])
  const rewind = elements(f.tree).find(node => node.type === 'DropdownMenuItem' && text(node).includes('回溯对话'))
  assert.ok(rewind, 'overflow menu contains 回溯对话')
  rewind.props.onSelect(); f.render()
  assert.equal(find(f, 'tabs').props.value, 'branches')
  assert.deepEqual(triggers(), ['对话', '执行过程', '回溯对话'])
  answerTree(f.calls.find(call => call.url.endsWith('/tree'))); await settle(); f.render()
  assert.doesNotMatch(text(f.tree), /\bmsg \d+\b/, 'raw msg #N jargon is hidden from branch cards')
  f.close()
})

// #64 `session-leaf-permission-mismatch`: 「从这里继续」 (POST /agent/sessions/<key>/leaf) was gated on
// endpoint.operate, but the protocol requires agent.configure: the built-in operator (endpoint.operate,
// no agent.configure) saw the button and was refused.
test('「从这里继续」 follows the protocol (agent.configure), not endpoint.operate', async () => {
  const branches = async granted => {
    const f = fixture('icqq:bot:group:room', granted); find(f, 'tabs').props.onValueChange('branches'); f.render()
    answerTree(f.calls.find(call => call.url.endsWith('/tree'))); await settle(); f.render()
    return f
  }
  const operator = await branches(new Set(['endpoint.view', 'endpoint.operate', 'agent.view', 'feature.view']))
  assert.ok(elements(operator.tree).some(node => node.type === 'p' && text(node) === 'FULL BRANCH PREVIEW'), 'the branch points are still shown')
  assert.equal(elements(operator.tree).find(node => node.type === 'button' && text(node) === '从这里继续'), undefined, 'no button the Host would refuse')
  assert.equal(find(operator, 'Dialog'), undefined)
  assert.match(text(operator.tree), /需要「修改 AI 与 Agent 设置」权限才能从其他消息继续/)
  operator.close()
  const configurer = await branches(new Set(['endpoint.view', 'agent.view', 'agent.configure']))
  const button = elements(configurer.tree).find(node => node.type === 'button' && text(node) === '从这里继续')
  assert.ok(button, 'agent.configure without endpoint.operate may switch')
  button.props.onClick(); configurer.render()
  elements(configurer.tree).find(node => node.type === 'button' && text(node) === '确认切换').props.onClick()
  assert.equal(configurer.calls.filter(call => call.init.method === 'POST').length, 1)
  assert.doesNotMatch(text(configurer.tree), /需要「修改 AI 与 Agent 设置」权限/)
  configurer.close()
})

test('the page description follows both abilities: chatting (endpoint.operate) and continuing from another message (the leaf route)', () => {
  // #64 sessions-description-permission-mismatch
  const description = granted => { const f = fixture('icqq:bot:group:room', granted); const value = find(f, 'page-header').props.description; f.close(); return value }
  assert.equal(description(new Set()), '按账号和会话查看记录（只读）。')
  assert.equal(description(new Set(['endpoint.operate'])), '按账号和会话查看记录，支持接着聊。')
  assert.equal(description(new Set(['agent.configure'])), '按账号和会话查看记录，支持从其他消息继续。')
  assert.equal(description(new Set(['endpoint.operate', 'agent.configure'])), '按账号和会话查看记录，支持接着聊或从其他消息继续。')
})

// #64 `session-origin-followup`: a hashed session's turns record the chat they came from, so its
// conversation is that chat's history. The Host's `conversation.endpoint.id` is an internal identity
// (`<plugin>\0<feature>\0<name>`); the account is `origin.endpoint`.
const hostOrigin = (kind, id, name) => ({ kind: 'im', platform: 'icqq', endpoint: 'bot', scope: kind, sceneId: id,
  conversation: { endpoint: { adapter: 'icqq', id: 'root/icqq\0adapter\0icqq~bot' }, kind, id, ...(name ? { name } : {}) } })

test('a personal session shows the chat its turns came from, read only once 「对话」 is opened', () => {
  const key = `personal-session:v1:${'a'.repeat(64)}`
  const turn = { turn_id: 't1', session_key: key, origin: hostOrigin('private', '10001'), principal: { display_name: '小明' } }
  const f = fixture(key, null, { turns: [turn] }); f.render()
  assert.equal(find(f, 'tabs').props.value, 'trace')
  assert.equal(find(f, 'conversation-history'), undefined, 'no chat is read behind the trace tab')
  find(f, 'tabs').props.onValueChange('conversation'); f.render()
  const history = find(f, 'conversation-history')
  assert.equal(history.props.sessionKey, 'icqq:bot:private:10001')
  assert.deepEqual(history.props.turns, [turn])
  assert.match(text(f.tree), /这里显示「icqq · 私聊 小明」的完整记录/)
  assert.equal(find(f, 'select-field'), undefined)
  assert.ok(elements(f.tree).some(node => node.type === 'a' && text(node) === '在会话中继续聊天'))
  assert.equal(f.traceReads.at(-1)[2], undefined, 'turns are still read by the key, not narrowed to the chat')
  assert.ok(!f.calls.some(call => call.url.includes('/trace-archive/sessions')), 'a personal page still queries no session directory')
  f.close()
})

test('a session that spans several chats lists them first and reads the chosen one', () => {
  const key = `personal-session:v1:${'b'.repeat(64)}`
  const turns = [{ origin: hostOrigin('group', '20001', '发布协调群') }, { origin: hostOrigin('private', '10001') }, { origin: hostOrigin('group', '20001') }]
  const f = fixture(key, null, { turns }); find(f, 'tabs').props.onValueChange('conversation'); f.render()
  const select = find(f, 'select-field')
  assert.deepEqual(select.props.options, [{ value: 'icqq:bot:group:20001', label: 'icqq · 群 发布协调群' }, { value: 'icqq:bot:private:10001', label: 'icqq · 私聊 10001' }])
  assert.equal(find(f, 'conversation-history').props.sessionKey, 'icqq:bot:group:20001')
  select.props.onValueChange('icqq:bot:private:10001'); f.render()
  assert.equal(find(f, 'conversation-history').props.sessionKey, 'icqq:bot:private:10001')
  f.navigate(`personal-session:v1:${'c'.repeat(64)}`); f.render()
  find(f, 'tabs').props.onValueChange('conversation'); f.render()
  assert.equal(find(f, 'select-field').props.value, 'icqq:bot:group:20001', 'the choice belongs to its session')
  f.close()
})

test('the conversation tab does not claim 「没找到」 while the turns load or when they could not be read', async () => {
  const key = `scene-task:v1:${'9f8e7d6c'.repeat(8)}`
  for (const [state, type] of [[{ loading: true }, 'status-state'], [{ error: 'READ FAILED', errorKind: 'other' }, 'error-alert']]) {
    const f = fixture(key, null, state)
    f.calls.find(call => call.url.endsWith('/trace-archive/sessions')).resolve({ ok: true, json: async () => ({ success: true, data: [] }) })
    await settle(); f.render(); find(f, 'tabs').props.onValueChange('conversation'); f.render()
    const panel = elements(f.tree).find(node => node.type === 'tabs-content' && node.props.value === 'conversation')
    assert.ok(elements(panel).some(node => node.type === type))
    assert.ok(!elements(panel).some(node => node.type === 'empty-state'))
    f.close()
  }
})

test('the header counts sessions by where they came from, and an account filter keeps hashed sessions of that account', async () => {
  const f = fixture()
  const rows = [
    { session_key: `scene-task:v1:${'1'.repeat(64)}`, origin: hostOrigin('group', '20001', '发布协调群'), platform: 'icqq', scope_kind: 'group', scene_label: '发布协调群' },
    { session_key: `personal-session:v1:${'2'.repeat(64)}`, origin: hostOrigin('group', '20001') },
    { session_key: `personal-session:v1:${'3'.repeat(64)}`, origin: hostOrigin('private', '10001') },
    { session_key: `scene-task:v1:${'4'.repeat(64)}`, origin: { ...hostOrigin('group', '9'), endpoint: 'other' } },
    { session_key: 'schedule:job', origin: { kind: 'schedule', jobId: 'job' } },
  ].map((row, index) => ({ turns: 1, last_started_at: 10 - index, last_status: 'completed', ...row }))
  f.calls.find(call => call.url.endsWith('/trace-archive/sessions')).resolve({ ok: true, json: async () => ({ success: true, data: rows }) })
  await settle(); f.render()
  assert.match(text(find(f, 'page-header').props.actions), /群聊与频道 3 · 私聊 1 · 其他 1/)
  f.setParams({ sessionKey: 'icqq:bot:group:room', adapter: 'icqq', endpoint: 'bot' }); f.render()
  assert.deepEqual(find(f, 'session-picker').props.recent.map(row => row.sessionKey), rows.slice(0, 3).map(row => row.session_key))
  f.close()
})

test('a viewer without endpoint.operate still reads the turns that place a key-only session, when the Host allows it', () => {
  const key = `personal-session:v1:${'d'.repeat(64)}`
  const viewer = fixture(key, new Set(['endpoint.view', 'agent.view'])); assert.equal(viewer.traceReads.at(-1)[0], key); viewer.close()
  const denied = fixture(key, new Set(['endpoint.view'])); assert.equal(denied.traceReads.at(-1)[0], ''); denied.close()
  const address = fixture('icqq:bot:group:room', new Set(['endpoint.view', 'agent.view'])); assert.equal(address.traceReads.at(-1)[0], ''); address.close()
})

test('「对话」 of a hashed session waits for the session list, and stays mounted once opened', async () => {
  const key = `scene-task:v1:${'5'.repeat(64)}`
  const f = fixture(key); find(f, 'tabs').props.onValueChange('conversation'); f.render()
  assert.ok(find(f, 'status-state')); assert.equal(find(f, 'empty-state'), undefined)
  f.calls.find(call => call.url.endsWith('/trace-archive/sessions')).resolve({ ok: true, json: async () => ({ success: true, data: [
    { session_key: key, turns: 1, last_started_at: 1, last_status: 'completed', origin: hostOrigin('group', '20001') }] }) })
  await settle(); f.render()
  assert.equal(find(f, 'conversation-history').props.sessionKey, 'icqq:bot:group:20001')
  find(f, 'tabs').props.onValueChange('trace'); f.render()
  assert.ok(find(f, 'conversation-history'), 'coming back keeps the loaded pages')
  f.navigate(`scene-task:v1:${'6'.repeat(64)}`); f.render()
  assert.equal(find(f, 'conversation-history'), undefined, 'another session is read only when opened')
  f.close()
})
