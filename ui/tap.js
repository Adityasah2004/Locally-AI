/* Passes microphone samples to the page for live voice. */
class Tap extends AudioWorkletProcessor { process(i) { const c = i[0] && i[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; } }
registerProcessor("lai-tap", Tap);
