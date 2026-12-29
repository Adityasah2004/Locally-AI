// Only the setup guide gets this, and only these calls.
const { contextBridge, ipcRenderer } = require("electron");
const call = (name) => async (...a) => { const r = await ipcRenderer.invoke("setup:" + name, ...a); if (r && r.error) throw new Error(r.error); return r; };
contextBridge.exposeInMainWorld("app", {
  info: call("info"), install: call("install"), stop: call("stop"), ask: call("ask"), pickFolder: call("pickFolder"), folder: call("folder"), open: call("open"), finish: call("finish"),
  onProgress: (f) => ipcRenderer.on("progress", (_e, p) => f(p)) });
