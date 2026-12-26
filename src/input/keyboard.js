// Keyboard state by physical key (e.code), so the layout (QWERTY, AZERTY, Dvorak) doesn't move
// the controls. MacBook care:
//   - Cmd is the OS's: while it's held, macOS swallows the keyups of other keys, so any Meta
//     press or release clears every held key (no boat stuck turning after Cmd+Tab).
//   - Losing focus or hiding the tab clears them too.
//   - Ctrl+arrows and F-keys belong to Mission Control and the media keys; nothing here uses them.
// Presses are queued and handed out once (takePresses), so a tap shorter than a frame still
// counts and a held key doesn't repeat.

// Keys whose browser default (scrolling, focus moves, Firefox's quick find) must not fire.
const BLOCK = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Tab', 'Slash', 'Quote']);

// opts: { target: where key events arrive (window), doc: for visibilitychange (document) }
export function createKeyboard(opts = {}) {
  const target = opts.target ?? globalThis.window;
  const doc = opts.doc ?? globalThis.document;
  const down = new Set();
  let presses = new Set();

  const clear = () => down.clear();
  const onDown = e => {
    if (e.key === 'Meta' || e.code === 'MetaLeft' || e.code === 'MetaRight' || e.metaKey) { clear(); return; }
    if (e.ctrlKey || e.altKey) return;   // leave OS and browser shortcuts alone
    if (BLOCK.has(e.code) && e.preventDefault) e.preventDefault();
    if (!e.repeat && !down.has(e.code)) presses.add(e.code);
    down.add(e.code);
  };
  const onUp = e => {
    if (e.key === 'Meta' || e.code === 'MetaLeft' || e.code === 'MetaRight') { clear(); return; }
    down.delete(e.code);
  };
  const onVis = () => { if (doc && doc.visibilityState === 'hidden') clear(); };

  target?.addEventListener('keydown', onDown);
  target?.addEventListener('keyup', onUp);
  target?.addEventListener('blur', clear);
  doc?.addEventListener('visibilitychange', onVis);

  return {
    isDown: code => down.has(code),
    get shift() { return down.has('ShiftLeft') || down.has('ShiftRight'); },
    // Every key pressed since the last call, once each.
    takePresses() { const p = presses; presses = new Set(); return p; },
    held: () => [...down],
    clear,
    detach() {
      target?.removeEventListener('keydown', onDown);
      target?.removeEventListener('keyup', onUp);
      target?.removeEventListener('blur', clear);
      doc?.removeEventListener('visibilitychange', onVis);
    },
  };
}
