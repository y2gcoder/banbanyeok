// The server can paint result controls before the router installs React's
// event listeners. Queue those early clicks and replay them in order once the
// result screen hydrates, so the final state matches what the user tapped.
// Capture stays on until the queue drains: a click during the replay (a real one, or the click a
// key press synthesizes) joins the end of the queue. The replay's own click() is the only one skipped.
// Leaving the screen stops the replay: a detached screen, or a click on a link that opens in this tab.
// A modal dialog also stops it, because the controls behind it cannot be reached.
// The share button is the last tap of a replay (data-early-result-final). It waits until the screen shows the
// result of the taps before it (no data-early-result-stale), so the link and the text it sends agree, and
// it stays in the queue until its click, so leaving the screen cancels it and a second tap is swallowed.
// Taps queued after it are dropped: sharing opens a surface of its own (the system sheet, or the link dialog
// that a rejected navigator.share opens a moment later), and the user has seen nothing happen before it.
// While it waits, a real tap on any other button acts at once; navigator.share() needs a live user activation
// (about five seconds), so a slow hydration makes it reject and the app opens its link dialog instead.
// At most 64 clicks wait at once. Each key must be unique on the page.
// An ambiguous key replays nothing rather than the wrong card.
// `bby:early-clicks-replayed` fires on window once the replay ends.
export const captureEarlyResultClick = `(() => {
  const initialUrl = location.href;
  const limit = 64;
  const pending = [];
  let main = null;
  let replaying = false;
  let waitingForResult = false;
  function capture(event) {
    if (replaying) return;
    if (main ? !main.isConnected : location.href !== initialUrl) return;
    const plain = event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
    const target = event.target instanceof Element ? event.target : null;
    const link = main && plain && event.isTrusted && target ? target.closest('a[href]') : null;
    if (link && link.target !== '_blank') pending.length = 0;
    if (pending.length >= limit) return;
    const button = target ? target.closest('button[data-early-result-click]') : null;
    if (!button || button.disabled || event.defaultPrevented || !plain) return;
    if (!event.isTrusted && !main) return;
    const final = button.hasAttribute('data-early-result-final');
    if (waitingForResult && !final) return;
    const key = button.dataset.earlyResultClick;
    if (final && pending.includes(key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    pending.push(key);
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  window.addEventListener('click', capture, true);
  window.bbyFinishResultHydration = async (target) => {
    delete window.bbyFinishResultHydration;
    if (location.href === initialUrl) {
      main = target;
      const find = (key) => main.querySelectorAll('button[data-early-result-click="' + CSS.escape(key) + '"]');
      const modalOpen = () => document.querySelector('[data-slot="dialog-content"]');
      while (pending.length > 0) {
        if (!main.isConnected || modalOpen()) break;
        const key = pending[0];
        let buttons = find(key);
        const final = buttons.length === 1 && buttons[0].hasAttribute('data-early-result-final');
        if (final) {
          waitingForResult = true;
          while (main.isConnected && main.hasAttribute('data-early-result-stale')) {
            await new Promise((resolve) => setTimeout(resolve, 16));
          }
          waitingForResult = false;
          if (!main.isConnected || modalOpen()) break;
          if (pending[0] !== key) continue;
          buttons = find(key);
        }
        pending.shift();
        if (buttons.length === 1) {
          replaying = true;
          try {
            buttons[0].click();
          } finally {
            replaying = false;
          }
        }
        if (final) break;
        await new Promise((resolve) => setTimeout(resolve));
      }
    }
    window.removeEventListener('click', capture, true);
    pending.length = 0;
    window.dispatchEvent(new Event('bby:early-clicks-replayed'));
  };
})();`;

export function EarlyResultClicks() {
  return <script id="early-result-clicks">{captureEarlyResultClick}</script>;
}
