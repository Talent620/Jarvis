// Preload izolowanego okna Zero-Context Key Ingestion (osobny kanał IPC, bez dostępu do głównego renderera).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("secretIngest", {
  onConfig: (cb) => ipcRenderer.once("secret-ingest:config", (_e, cfg) => cb(cfg || {})),
  submit: (value) => ipcRenderer.invoke("secret-ingest:submit", String(value || "")),
  cancel: () => ipcRenderer.send("secret-ingest:cancel"),
});
