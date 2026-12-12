// Löst Excalidraw-Aktionen aus, die es nur als Tastenkürzel gibt (Rückgängig, Gruppieren, Ebenenreihenfolge …).
// Excalidraw hört bei handleKeyboardGlobally auf document; synthetische Ereignisse werden wie echte behandelt.
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform) || /Mac OS X/.test(navigator.userAgent);

export function sendKey(key: string, opts: { mod?: boolean; shift?: boolean; alt?: boolean; code?: string } = {}) {
  const mac = isMac();
  const code = opts.code ?? (key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key === "[" ? "BracketLeft" : key === "]" ? "BracketRight" : key);
  const ev = new KeyboardEvent("keydown", {
    key, code, bubbles: true, cancelable: true,
    ctrlKey: !!opts.mod && !mac, metaKey: !!opts.mod && mac, shiftKey: !!opts.shift, altKey: !!opts.alt,
  });
  (document.querySelector<HTMLElement>(".ds-canvas .excalidraw") ?? document).dispatchEvent(ev);
}

export const actions = {
  undo: () => sendKey("z", { mod: true }),
  redo: () => sendKey("z", { mod: true, shift: true }),
  group: () => sendKey("g", { mod: true }),
  ungroup: () => sendKey("g", { mod: true, shift: true }),
  duplicate: () => sendKey("d", { mod: true }),
  remove: () => sendKey("Delete", { code: "Delete" }),
  lock: () => sendKey("l", { mod: true, shift: true }),
  bringToFront: () => sendKey("]", { mod: true, shift: true }),
  sendToBack: () => sendKey("[", { mod: true, shift: true }),
  bringForward: () => sendKey("]", { mod: true }),
  sendBackward: () => sendKey("[", { mod: true }),
  copy: () => document.execCommand("copy"),
};
