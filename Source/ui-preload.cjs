const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mwbVisualApi", {
    getInitialContext: () => ipcRenderer.invoke("mwb-visual:get-initial-context"),
    listSchemas: (config) => ipcRenderer.invoke("mwb-visual:list-schemas", config),
    introspectSchema: (config, schema) => ipcRenderer.invoke("mwb-visual:introspect-schema", { config, schema }),
    exportSvg: (payload) => ipcRenderer.invoke("mwb-visual:export-file", payload),
});
