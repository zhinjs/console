import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const root = new URL('../console-ui/src/', import.meta.url)
const moduleUrl = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const compile = (source, fileName) => ts.transpileModule(source, {
 fileName, compilerOptions: {module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
}).outputText
const sectionsUrl = new URL('navigation-sections.mjs',root).href
const routesUrl = new URL('console-routes.mjs',root).href
const pluginPagesUrl = new URL('plugin-pages.mjs',root).href
// The taxonomy imports the sections module relatively; a data: URL needs it absolute.
const taxonomy = await import(moduleUrl(compile(await readFile(new URL('navigation-taxonomy.ts',root),'utf8'),'navigation-taxonomy.ts').replace("'./navigation-sections.mjs'",JSON.stringify(sectionsUrl)).replace("'./console-routes.mjs'",JSON.stringify(routesUrl)).replace("'./plugin-pages.mjs'",JSON.stringify(pluginPagesUrl))))
const {
  NAV_GROUPS, NAV_GROUP_ORDER, PRIMARY_NAV_GROUP_ORDER, FOOTER_NAV_GROUP_ORDER, DEVELOPER_NAV_GROUPS,
  isDeveloperRoute, placePluginRoute, markPluginRoute, planPluginRoute,
} = taxonomy
const {describePluginPage} = await import(pluginPagesUrl)
const {CONSOLE_PATHS,LEGACY_ROUTE_REDIRECTS} = await import(routesUrl)
const {routeSectionId} = await import(sectionsUrl)

test('restored navigation taxonomy order and legacy plugin groups stay intact', () => {
 assert.deepEqual([...PRIMARY_NAV_GROUP_ORDER],['总览','会话','渠道','AI 中心','插件','应用','访问控制'])
 assert.deepEqual([...FOOTER_NAV_GROUP_ORDER],['设置','运行维护','运维'])
 assert.deepEqual([...NAV_GROUP_ORDER],[...PRIMARY_NAV_GROUP_ORDER,...FOOTER_NAV_GROUP_ORDER])
 assert.deepEqual([...DEVELOPER_NAV_GROUPS],['运行维护','开发者工具','运维'])
 assert.equal(NAV_GROUPS.OVERVIEW,'总览')
 assert.equal(NAV_GROUPS.APPS,'应用')
 assert.equal(NAV_GROUPS.OPS,'运维')
 assert.equal(NAV_GROUPS.ACCESS,'访问控制')
 assert.equal(NAV_GROUPS.SETTINGS,'设置')
 assert.equal(NAV_GROUPS.DEVELOPER,'开发者工具')
 assert.equal(NAV_GROUPS.BOT,'机器人')
 assert.equal(NAV_GROUPS.ADVANCED,'高级')
})

test('Sandbox lands in 会话 and ungrouped plugin pages default to 插件 without mutating provider input', () => {
 const element = {}, sandbox = {path:'/sandbox',name:'会话',element,meta:{fullWidth:true}}
 const placed = placePluginRoute(sandbox)
 assert.equal(placed.path,'/chat')
 assert.equal(placed.meta.group,NAV_GROUPS.WORK)
 assert.equal(placed.meta.order,0)
 assert.equal(placed.element,element)
 assert.equal(placed.meta.fullWidth,true)
 assert.deepEqual(sandbox.meta,{fullWidth:true})
 const calendar = {path:'/calendar',name:'日历',meta:{order:23,titleI18n:{en:'Calendar'}}}
 const plugin = placePluginRoute(calendar)
 assert.equal(plugin.meta.group,NAV_GROUPS.PLUGINS)
 assert.equal(plugin.meta.order,23)
 assert.deepEqual(plugin.meta.titleI18n,{en:'Calendar'})
})

test('a declared metadata.section (id or label) wins over the group; unknown sections are ignored', () => {
 const route = {path:'/backup',name:'备份',meta:{group:'My tools',order:3}}
 assert.equal(placePluginRoute(route,'ops').meta.group,'运维')
 assert.equal(placePluginRoute(route,'运维').meta.group,'运维')
 assert.equal(placePluginRoute({...route,meta:{...route.meta,section:'overview'}}).meta.group,'总览')
 assert.equal(placePluginRoute(route,'nowhere'),route)
 assert.equal(placePluginRoute(route,'ops').meta.order,3)
 assert.equal(route.meta.group,'My tools')
 // The sidebar reads the same declaration from route metadata.
 assert.equal(routeSectionId({path:'/x',meta:{section:'plugins',group:'运维'}}),'plugins')
})

test('explicit third-party navigation groups and pathless registrations stay unchanged; non-section groups show under 功能', () => {
 for (const group of ['团队应用','机器人','高级']) {
  const route = {path:'/calendar',meta:{group,order:7}}
  assert.equal(placePluginRoute(route),route)
  assert.equal(routeSectionId(route),'features')
 }
 assert.equal(routeSectionId({path:'/p',meta:{group:'插件'}}),'plugins')
 const route = {name:'Deferred page'}
 assert.equal(placePluginRoute(route),route)
 assert.equal(placePluginRoute(route,'ops'),route)
})

// Execute the real registration function with lightweight page identifiers;
// the navigation contract does not require mounting each page's data requests.
async function registeredBuiltinRoutes() {
 const source = ts.createSourceFile('registerBuiltinShell.tsx',await readFile(new URL('registerBuiltinShell.tsx',root),'utf8'),ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX)
 const imports = source.statements.filter(ts.isImportDeclaration)
 const defaults = imports.flatMap(statement=>[...(statement.importClause?.name ? [statement.importClause.name.text] : []),...(statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings) ? statement.importClause.namedBindings.elements.map(item=>item.name.text).filter(name=>name==='LegacyRedirect'||name==='Navigate') : [])])
 const declarations = defaults.map(name=>`const ${name}=${JSON.stringify(name)};`).join('\n')
 // Pages loaded on first visit (`lazyPage`, #64 `route-code-splitting`) keep their name as the identifier too.
 const lazyLoader = `const lazyPage=load=>{const name=String(load).match(/pages\\/([\\w/-]+)/)?.[1];return 'lazy:'+name};`
 const body = source.statements.filter(statement=>!ts.isImportDeclaration(statement)).map(statement=>ts.createPrinter().printNode(ts.EmitHint.Unspecified,statement,source)).join('\n')
 let code = compile(`${declarations}\n${lazyLoader}\nconst NAV_GROUPS=${JSON.stringify(NAV_GROUPS)};\nconst P=${JSON.stringify(CONSOLE_PATHS)},LEGACY_ROUTE_REDIRECTS=${JSON.stringify(LEGACY_ROUTE_REDIRECTS)};\nconst REPLAY_PERMISSION='replay',AMBIENT_STATUS_PERMISSION='ambient',SKILLS_STATUS_PERMISSION='skills';\nexport const routes=[]; const app={addRoute:route=>routes.push(route),getRoutes:()=>routes};\n${body}`,'registerBuiltinShell.tsx')
 code = code.replace('"react/jsx-runtime"',JSON.stringify(import.meta.resolve('react/jsx-runtime')))
 const registration = await import(moduleUrl(code))
 registration.registerBuiltinConsolePages()
 return registration.routes
}

test('builtin route grouping preserves deep links, hidden detail ownership and permission declarations', async () => {
 const routes = await registeredBuiltinRoutes()
 const byPath = new Map(routes.map(route=>[route.path,route]))
 const expected = {
  '/dashboard':'OVERVIEW','/attention':'OVERVIEW','/onboarding':'OVERVIEW','/account':'OVERVIEW','/:adapter/:endpointId':'OVERVIEW',
  '/scope':'ACCOUNTS','/scope/:adapter':'ACCOUNTS','/scope/:adapter/:endpoint':'ACCOUNTS','/scope/:adapter/:endpoint/:conversation':'ACCOUNTS','/agent/sessions':'WORK','/chat-members':'WORK','/schedules':'WORK','/ops/schedules':'WORK',
  '/ai':'AI','/features/ai':'AI','/features/ai/skills':'AI','/features/ai/ambient':'AI','/features/ai/workrooms':'AI','/features/ai/workrooms/catalog':'AI','/agent/workbench':'AI','/agent/replay':'AI','/agent/usage':'AI',
  '/features':'FEATURES','/features/global/:plugin':'FEATURES',
  '/plugins':'PLUGINS','/plugins/:name':'PLUGINS','/marketplace':'PLUGINS','/use-cases/group-welcome':'PLUGINS',
  '/config':'SETTINGS','/logs':'SETTINGS','/ops/config':'SETTINGS','/ops/env':'SETTINGS','/ops/self-check':'SETTINGS',
  '/introspection':'DEVELOPER','/permissions':'DEVELOPER','/scenario-lab':'DEVELOPER','/ops/instance':'DEVELOPER','/ops/terminal':'DEVELOPER','/ops/database':'DEVELOPER','/ops/files':'DEVELOPER',
  '/access/users':'ACCESS','/access/roles':'ACCESS','/access/tokens':'ACCESS','/access/audit':'ACCESS',
 }
 for (const [path,group] of Object.entries(expected)) assert.equal(byPath.get(path)?.meta?.group,NAV_GROUPS[group],path)
 for (const [path,parent] of [['/plugins/:name','/plugins'],['/agent/replay','/ai'],['/permissions','/introspection'],['/features/ai/workrooms/catalog','/features/ai/workrooms'],['/scope/:adapter','/scope'],['/use-cases/group-welcome','/plugins'],['/features/global/:plugin','/features'],['/scope/:adapter/:endpoint','/scope/:adapter'],['/scope/:adapter/:endpoint/:conversation','/scope/:adapter/:endpoint'],['/features/ai','/ai'],['/ops/schedules','/schedules'],['/ops/terminal','/terminal']]) {
  assert.equal(byPath.get(path).parent,parent,path)
  assert.equal(byPath.get(path).meta.hideInMenu,true,path)
 }
 assert.deepEqual(byPath.get('/agent/replay').requiredPermissions,['replay'])
 assert.deepEqual(byPath.get('/features/ai/ambient').requiredPermissions,['ambient'])
 assert.deepEqual(byPath.get('/features/ai/skills').requiredPermissions,['skills'])
 assert.deepEqual(byPath.get('/agent/usage').requiredPermissions,['control:read'])
 for (const path of ['/onboarding','/account','/scope']) assert.equal(byPath.get(path).meta.hideInMenu,true,path)
 assert.equal(isDeveloperRoute(byPath.get('/logs')),false,'/logs is visible to normal users by default')
 assert.equal(isDeveloperRoute(byPath.get('/agent/sessions')),true,'/agent/sessions is developer-only in the sidebar')
 // 访问控制 holds exactly the four ADR 0049 pages.
 assert.deepEqual(routes.filter(route=>!Object.hasOwn(LEGACY_ROUTE_REDIRECTS,route.path) && routeSectionId(route)==='access').map(route=>route.path),['/access/users','/access/roles','/access/tokens','/access/audit'])
})

test('every old route is registered as a hidden redirect or restored compatibility page', async () => {
 const routes = await registeredBuiltinRoutes()
 const directRestored = new Set(['/config','/env','/files','/database','/tasks','/cron','/assistant/jobs','/endpoints','/endpoints/:adapter/:endpointId'])
 for (const [path,rule] of Object.entries(LEGACY_ROUTE_REDIRECTS)) {
  const route = routes.find(item=>item.path===path)
  assert.ok(route,path)
  if (!directRestored.has(path)) {
   assert.equal(route.meta.hideInMenu,true,path)
   assert.equal(route.parent,rule.to,path)
   assert.equal(route.element.type,'LegacyRedirect',path)
  }
  assert.ok(routes.some(item=>item.path===rule.to && !Object.hasOwn(LEGACY_ROUTE_REDIRECTS,item.path)),`${path} -> ${rule.to} is a registered page`)
 }
 for (const path of ['/config','/env','/files','/database','/tasks','/cron','/assistant/jobs','/agent/models','/agent/skills','/agent/ambient','/agent/workrooms','/agent/workrooms/catalog','/endpoints','/endpoints/:adapter/:endpointId','/features/adapters','/features/adapters/:adapter','/features/adapters/:adapter/endpoints/:endpoint','/features/adapters/:adapter/endpoints/:endpoint/conversations/:conversation']) assert.ok(Object.hasOwn(LEGACY_ROUTE_REDIRECTS,path),path)
})

// ADR 0063 决策 3 revises the 0052 rule: only pages without an owning plugin (the project's own) still
// reach the 功能 menu, under 插件页面; plugin pages and adapter pages are covered below.
test('pages without an owning plugin are marked for the 插件页面 group of 功能', async () => {
 const {buildNavigation} = await import(sectionsUrl)
 const backup = {path:'/p-backup',name:'备份',meta:{group:NAV_GROUPS.FEATURES,order:23}}
 const marked = markPluginRoute(backup)
 assert.equal(marked.meta.pluginPage,true)
 assert.equal(marked.meta.hideInMenu,undefined)
 assert.deepEqual(backup.meta,{group:NAV_GROUPS.FEATURES,order:23},'input is not mutated')
 const core = [
  {path:CONSOLE_PATHS.features,meta:{group:NAV_GROUPS.FEATURES,order:0}},
  {path:CONSOLE_PATHS.ai,meta:{group:NAV_GROUPS.FEATURES,order:2}},
 ]
 const notes = markPluginRoute({path:'/p-notes',meta:{group:NAV_GROUPS.FEATURES,order:1}})
 const features = buildNavigation([...core,notes,marked]).flatMap(tier => tier.sections).find(section => section.id === 'features')
 assert.deepEqual(features.groups.map(group => [group.id,group.label,group.routes.map(route => route.path)]),[
  ['core','核心',[CONSOLE_PATHS.features,CONSOLE_PATHS.ai]],
  ['plugin','插件页面',['/p-notes','/p-backup']],
 ])
 assert.deepEqual(features.routes.map(route => route.path),[CONSOLE_PATHS.features,CONSOLE_PATHS.ai,'/p-notes','/p-backup'],'core pages come first even when a page orders itself earlier')
 const onlyPlugins = buildNavigation([notes]).flatMap(tier => tier.sections)[0]
 assert.deepEqual(onlyPlugins.groups.map(group => group.id),['plugin'])
})

test('a plugin page becomes a concrete /plugins/<plugin>/<page> tab out of the menu; its old path no longer redirects (ADR 0063 P4)', () => {
 const element = {}
 const rss = {path:'/rss',name:'RSS 订阅',element,requiredPermissions:['rss.read'],meta:{group:NAV_GROUPS.FEATURES,order:20,section:'ops',fullWidth:true,titleI18n:{en:'RSS feeds'}}}
 const entry = {id:'index',name:'index',owner:'root/rss',route:'/rss',meta:{section:'ops',description:'订阅列表',keywords:{'zh-CN':['订阅'],en:['feeds']}}}
 const plan = planPluginRoute(rss,describePluginPage(entry))
 assert.equal(plan.page.path,'/plugins/rss/index')
 assert.ok(!/[:*]/.test(plan.page.path),'a concrete path the command palette can open')
 assert.equal(plan.page.element,element,'the page keeps its own element')
 assert.equal(plan.page.parent,CONSOLE_PATHS.plugins)
 assert.equal(plan.page.meta.hideInMenu,true)
 assert.equal(plan.page.meta.group,NAV_GROUPS.PLUGINS)
 assert.equal(routeSectionId(plan.page),'plugins')
 assert.equal(plan.page.meta.section,undefined,'a declared section no longer places the page')
 assert.equal(plan.page.meta.fullWidth,undefined,'the tab sits in the plugin detail column')
 assert.equal(plan.page.meta.order,20)
 assert.deepEqual(plan.page.meta.titleI18n,{en:'RSS feeds'})
 assert.deepEqual(plan.page.requiredPermissions,['rss.read'])
 assert.deepEqual(plan.page.meta.pluginTab,{kind:'tab',plugin:'rss',page:'index',legacyPath:'/rss',href:'/plugins/rss/index',keywords:['订阅','feeds'],description:'订阅列表'})
 assert.equal(plan.sectionIgnored,'ops','the deprecated section is reported for a warning')
 assert.equal(plan.redirect,undefined,'no redirect at the old path')
 assert.equal(plan.redirectTo,undefined)
 assert.deepEqual(rss.meta,{group:NAV_GROUPS.FEATURES,order:20,section:'ops',fullWidth:true,titleI18n:{en:'RSS feeds'}},'input is not mutated')
 // pages/<name> lives at /<plugin>/p-<name> on the Host.
 const history = planPluginRoute({path:'/rss/p-history',name:'历史'},describePluginPage({id:'history',owner:'root/rss',route:'/rss/p-history'}))
 assert.equal(history.page.path,'/plugins/rss/history')
 assert.equal(history.sectionIgnored,undefined)
 // Without an entry (a hand-registered route) the path still names the plugin.
 assert.equal(planPluginRoute({path:'/calendar',name:'日历'}).page.path,'/plugins/calendar/index')
 // A page hidden from navigation keeps its route but gets no tab.
 assert.equal(planPluginRoute({path:'/rss/p-raw',name:'Raw',meta:{hideInMenu:true}}).page.meta.pluginTab.hidden,true)
})

test('the Sandbox normalizes to /chat with /sandbox redirect, and project pages default to 插件 without redirect', () => {
 const sandbox = planPluginRoute({path:'/sandbox',name:'会话',meta:{fullWidth:true}},describePluginPage({id:'index',owner:'root/sandbox',route:'/sandbox'}))
 assert.equal(sandbox.page.path,'/chat')
 assert.equal(sandbox.page.meta.group,NAV_GROUPS.WORK)
 assert.equal(sandbox.page.meta.fullWidth,true)
 assert.equal(sandbox.redirect.path,'/sandbox')
 assert.equal(sandbox.redirectTo,'/chat')
 const project = planPluginRoute({path:'/p-backup',name:'备份'},describePluginPage({id:'backup',owner:'root',route:'/p-backup'}))
 assert.equal(project.page.path,'/p-backup')
 assert.equal(project.page.meta.group,NAV_GROUPS.PLUGINS)
 assert.equal(project.redirect,undefined)
})

test('an adapter page is not mounted twice: its old path redirects to the adapter object page', () => {
 const entry = {id:'index',owner:'root/adapter-icqq',route:'/icqq',blueprint:{kind:'zhin.console.adapter-page',adapterKey:'icqq'},meta:{keywords:['QQ 个人号']}}
 for (const plan of [planPluginRoute({path:'/icqq',name:'ICQQ',icon:'MessageCircle'},describePluginPage(entry)),planPluginRoute({path:'/icqq',name:'ICQQ',icon:'MessageCircle'},null,{adapterKey:'icqq'})]) {
  assert.equal(plan.page,undefined,'no second copy of the connection management')
  assert.equal(plan.redirectTo,'/scope/icqq')
  assert.equal(plan.redirect.path,'/icqq','old links, onboarding cards and the palette still reach it')
  assert.equal(plan.redirect.parent,CONSOLE_PATHS.scope)
  assert.equal(plan.redirect.meta.hideInMenu,true)
  assert.equal(plan.redirect.meta.adapterPage,true)
  assert.equal(routeSectionId(plan.redirect),'sessions')
  assert.equal(plan.redirect.meta.pluginTab.kind,'adapter')
  assert.equal(plan.redirect.meta.pluginTab.href,'/scope/icqq')
 }
 assert.deepEqual(planPluginRoute({path:'/icqq',name:'ICQQ'},describePluginPage(entry)).redirect.meta.pluginTab.keywords,['QQ 个人号'])
})

// 消息试验台 is a developer tool (preview a plugin's messages, export a regression) under 开发者工具.
test('消息试验台 sits in 开发者工具 with feature.view permission at /scenario-lab', async () => {
 const {canSeeRoute} = await import(sectionsUrl)
 const {resolveNavigationLocation} = await import(new URL('navigation-location.mjs',root).href)
 const routes = (await registeredBuiltinRoutes()).filter(route=>!Object.hasOwn(LEGACY_ROUTE_REDIRECTS,route.path))
 const lab = routes.find(route=>route.path==='/scenario-lab')
 assert.equal(CONSOLE_PATHS.scenarioLab,'/scenario-lab','the address is unchanged, so no redirect is needed')
 assert.equal(isDeveloperRoute(lab),true)
 assert.equal(lab.meta.group,NAV_GROUPS.DEVELOPER)
 const location = resolveNavigationLocation(routes,'/scenario-lab',(pattern,pathname)=>pattern===pathname)
 assert.equal(location.current.path,'/scenario-lab')
 assert.equal(location.group,NAV_GROUPS.DEVELOPER)
 // Its own permission (feature.view) still decides who sees it.
 const access = names => ({unrestricted:false,permissions:new Set(names),scoped:[]})
 assert.equal(canSeeRoute(lab,access(['feature.view'])),true,'feature.view still reaches it')
 assert.equal(canSeeRoute(lab,access(['ops.database.read'])),false,'an ops permission alone does not')
})
