// Farm runtime plugin, bundled into the page: `import()` waits for every chunk the module needs.
//
// Farm 1.x runs a dynamically imported module at once when its own code is registered, even while the chunks
// of its dependencies are still downloading for another `import()`. The missing modules evaluate to `{}`, and
// whoever read them keeps that for the life of the page: dialogs crashed with React error #130 when `/entries`
// answered before the shell's chunks had arrived. Asking for the module the way a first import does waits for
// the downloads under way and starts none twice.
export default {
  name: 'zhin-console-dynamic-import',
  bootstrap(system) {
    const runRegistered = system.farmDynamicRequire
    system.farmDynamicRequire = id => {
      const chunks = system.dynamicModuleResourcesMap[id]
      const waiting = !system.cache[id] && chunks
        && chunks.some(index => !system.resourceLoader.isResourceLoaded(system.dynamicResources[index].path))
      return waiting ? system.loadDynamicResources(id) : runRegistered.call(system, id)
    }
  },
}
