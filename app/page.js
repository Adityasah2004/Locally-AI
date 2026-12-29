// The app's own page gets only these two calls.
const { contextBridge, ipcRenderer } = require("electron");
const call = (name) => async (...a) => { const r = await ipcRenderer.invoke("page:" + name, ...a); if (r && r.error) throw new Error(r.error); return r; };
contextBridge.exposeInMainWorld("desktop", { guide: call("guide"), pdf: async (html) => (await call("pdf")(html)).data });
