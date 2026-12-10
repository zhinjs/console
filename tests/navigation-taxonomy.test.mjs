import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const root = new URL('../console-ui/src/', import.meta.url)
const moduleUrl = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
const compile = (source, fileName) => ts.transpileModule(source, {
 fileName, compilerOptions: {module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
}).outputText
const taxonomy = await import(moduleUrl(compile(await readFile(new URL('navigation-taxonomy.ts',root),'utf8'),'navigation-taxonomy.ts')))
const {NAV_GROUPS,PRIMARY_NAV_GROUP_ORDER,FOOTER_NAV_GROUP_ORDER,DEVELOPER_NAV_GROUPS,NAV_GROUP_ORDER,isDeveloperRoute,placePluginRoute} = taxonomy

test('standard mode primary groups, footer groups and developer groups preserve legacy plugin values', () => {
 assert.deepEqual(PRIMARY_NAV_GROUP_ORDER,['总览','会话','聊天账号','AI 中心','插件'])
 assert.deepEqual(FOOTER_NAV_GROUP_ORDER,['设置','运行维护'])
 assert.deepEqual(DEVELOPER_NAV_GROUPS,['运行维护','开发者工具'])
 assert.deepEqual(NAV_GROUP_ORDER,[...PRIMARY_NAV_GROUP_ORDER,...FOOTER_NAV_GROUP_ORDER])
 assert.equal(NAV_GROUPS.BOT,'机器人')
 assert.equal(NAV_GROUPS.ADVANCED,'高级')
 assert.equal(NAV_GROUPS.DAILY,'常用')
 assert.equal(NAV_GROUPS.FEATURES,'功能')
 assert.equal(NAV_GROUPS.OTHER,'其他')
 assert.equal(NAV_GROUPS.TASKS,'任务')
 assert.equal(isDeveloperRoute({meta:{developerOnly:true}}),true)
 assert.equal(isDeveloperRoute({meta:{group:NAV_GROUPS.OPERATIONS}}),true)
 assert.equal(isDeveloperRoute({meta:{group:NAV_GROUPS.DEVELOPER}}),true)
 assert.equal(isDeveloperRoute({meta:{group:NAV_GROUPS.AI}}),false)
})

test('Sandbox and ungrouped plugin pages get work placement without mutating provider input', () => {
 const element = {}, sandbox = {path:'/sandbox',name:'会话',element,meta:{fullWidth:true}}
 const placed = placePluginRoute(sandbox)
 assert.equal(placed.path,'/chat')
 assert.equal(placed.meta.group,NAV_GROUPS.WORK)
 assert.equal(placed.meta.order,0)
 assert.equal(placed.element,element)
 assert.equal(placed.meta.fullWidth,true)
 assert.equal(sandbox.path,'/sandbox')
 assert.deepEqual(sandbox.meta,{fullWidth:true})
 const chat = {path:'/chat',name:'会话',element,meta:{fullWidth:true}}
 const placedChat = placePluginRoute(chat)
 assert.equal(placedChat.path,'/chat')
 assert.equal(placedChat.meta.group,NAV_GROUPS.WORK)
 assert.equal(placedChat.meta.order,0)
 const calendar = {path:'/calendar',name:'日历',meta:{order:23,titleI18n:{en:'Calendar'}}}
 const plugin = placePluginRoute(calendar)
 assert.equal(plugin.meta.group,NAV_GROUPS.PLUGINS)
 assert.equal(plugin.meta.order,23)
 assert.deepEqual(plugin.meta.titleI18n,{en:'Calendar'})
})

test('explicit third-party navigation groups and pathless registrations stay unchanged', () => {
 for (const group of ['团队应用','机器人','高级']) {
  const route = {path:'/calendar',meta:{group,order:7}}
  assert.equal(placePluginRoute(route),route)
 }
 const route = {name:'Deferred page'}
 assert.equal(placePluginRoute(route),route)
})

// Execute the real registration function with lightweight page identifiers;
// the navigation contract does not require mounting each page's data requests.
async function registeredBuiltinRoutes() {
 const source = ts.createSourceFile('registerBuiltinShell.tsx',await readFile(new URL('registerBuiltinShell.tsx',root),'utf8'),ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX)
 const imports = source.statements.filter(ts.isImportDeclaration)
 const defaults = imports.flatMap(statement=>statement.importClause?.name ? [statement.importClause.name.text] : [])
 const declarations = defaults.map(name=>`const ${name}=${JSON.stringify(name)};`).join('\n')
 const body = source.statements.filter(statement=>!ts.isImportDeclaration(statement)).map(statement=>ts.createPrinter().printNode(ts.EmitHint.Unspecified,statement,source)).join('\n')
 let code = compile(`${declarations}\nconst Navigate='Navigate',useLocation=()=>({search:''}),useParams=()=>({});\nconst NAV_GROUPS=${JSON.stringify(NAV_GROUPS)};\nconst REPLAY_PERMISSION='replay',AMBIENT_STATUS_PERMISSION='ambient',SKILLS_STATUS_PERMISSION='skills';\nexport const routes=[]; const app={addRoute:route=>routes.push(route)};\n${body}`,'registerBuiltinShell.tsx')
 code = code.replace('"react/jsx-runtime"',JSON.stringify(import.meta.resolve('react/jsx-runtime')))
 const registration = await import(moduleUrl(code))
 registration.registerBuiltinConsolePages()
 return registration.routes
}

test('builtin route consolidation preserves all deep links, breadcrumb ownership, developer flags and permissions', async () => {
 const routes = await registeredBuiltinRoutes()
 const byPath = new Map(routes.map(route=>[route.path,route]))
 const expected = {
  '/dashboard':'OVERVIEW','/sandbox':'WORK','/agent/sessions':'WORK','/schedules':'WORK','/cron':'WORK','/assistant/jobs':'WORK','/endpoints':'OVERVIEW','/endpoints/:adapter/:endpointId':'OVERVIEW','/:adapter/:endpointId':'OVERVIEW',
  '/ai':'AI','/agent/models':'AI','/agent/ambient':'AI','/agent/skills':'AI','/agent/workbench':'AI','/agent/usage':'AI',
  '/agent/workrooms':'AI','/agent/workrooms/catalog':'AI','/agent/replay':'AI','/plugins':'AI',
  '/plugins/:name':'PLUGINS','/marketplace':'PLUGINS','/tasks':'PLUGINS','/use-cases/group-welcome':'PLUGINS',
  '/config':'SETTINGS','/env':'SETTINGS',
  '/logs':'OPERATIONS','/introspection':'OPERATIONS','/permissions':'OPERATIONS','/scenario-lab':'OPERATIONS',
  '/files':'OPERATIONS','/database':'OPERATIONS',
 }
 assert.deepEqual([...byPath.keys()].sort(),Object.keys(expected).sort())
 for (const [path,group] of Object.entries(expected)) assert.equal(byPath.get(path).meta.group,NAV_GROUPS[group],path)

 const standardVisible = routes.filter(route=>!route.meta?.hideInMenu && !isDeveloperRoute(route)).map(route=>route.path).sort()
 assert.deepEqual(standardVisible,['/agent/sessions','/ai','/config','/dashboard','/plugins','/schedules'])
 assert.equal(byPath.get('/endpoints').meta.hideInMenu,true)
 assert.equal(byPath.get('/:adapter/:endpointId').meta.hideInMenu,true)
 assert.equal(byPath.get('/:adapter/:endpointId').meta.fullWidth,true)
 assert.equal(routes.at(-1).path,'/:adapter/:endpointId','dynamic adapter/endpoint route is registered after all static routes')

 const developerVisible = routes.filter(route=>!route.meta?.hideInMenu && isDeveloperRoute(route)).map(route=>route.path).sort()
 assert.deepEqual(developerVisible,['/database','/files','/introspection','/logs'])

 for (const [path,parent] of [
  ['/sandbox','/chat'],
  ['/cron','/schedules'],['/assistant/jobs','/schedules'],
  ['/agent/models','/ai'],['/agent/ambient','/ai'],['/agent/skills','/ai'],['/agent/workbench','/ai'],['/agent/usage','/ai'],
  ['/agent/workrooms','/ai'],['/agent/workrooms/catalog','/ai'],['/agent/replay','/ai'],
  ['/plugins/:name','/plugins'],['/marketplace','/plugins'],['/tasks','/plugins'],['/use-cases/group-welcome','/plugins'],
  ['/endpoints','/dashboard'],['/endpoints/:adapter/:endpointId','/dashboard'],
  ['/env','/config'],
  ['/permissions','/introspection'],['/scenario-lab','/introspection'],
 ]) {
  assert.equal(byPath.get(path).parent,parent,path)
  assert.equal(byPath.get(path).meta.hideInMenu,true,path)
 }

 for (const devPath of ['/logs','/introspection','/permissions','/scenario-lab','/agent/workrooms','/agent/workrooms/catalog','/agent/replay','/env','/files','/database']) {
  assert.equal(byPath.get(devPath).meta.developerOnly,true,devPath)
 }

 assert.deepEqual(byPath.get('/agent/replay').requiredPermissions,['replay'])
 assert.deepEqual(byPath.get('/agent/ambient').requiredPermissions,['ambient'])
 assert.deepEqual(byPath.get('/agent/skills').requiredPermissions,['skills'])
 assert.deepEqual(byPath.get('/agent/usage').requiredPermissions,['control:read'])
})
