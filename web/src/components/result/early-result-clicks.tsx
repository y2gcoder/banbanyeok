// The server can paint result controls before the router installs React's
// event listeners. Queue those early clicks and replay them in order once the
// result screen hydrates, so the final state matches what the user tapped.
// Capture stays on until the queue drains: a click during the replay (a real one, or the click a
// key press synthesizes) joins the end of the queue. The replay's own click() is the only one skipped.
// Leaving the screen stops the replay: a detached screen, or a click on a link that opens in this tab.
// A modal dialog also stops it, because the controls behind it cannot be reached.
// The share button is replayed too. navigator.share() needs a live user activation (about five
// seconds), so a slow hydration makes it reject and the app opens its link dialog instead of the sheet.
// A button with data-early-result-once queues one tap at a time: a second tap while one is waiting is swallowed.
// A button with data-early-result-fresh is replayed only after the result it shares is current: while the screen
// carries data-early-result-stale (the result of the last tap has not arrived) the replay waits, so the link and
// the text it sends refer to the same result. After every tap the replay also waits while an element carries
// data-early-result-hold (the system sheet is open), so the link dialog that a rejected share opens is already
// there when the replay decides whether to go on. Each wait lasts at most 8 seconds.
// At most 64 clicks wait at once. Each key must be unique on the page.
// An ambiguous key replays nothing rather than the wrong card.
// `bby:early-clicks-replayed` fires on window once the replay ends.
export const captureEarlyResultClick = `(() => {
  const initialUrl = location.href;
  const limit = 64;
  const pending = [];
  let main = null;
  let replaying = false;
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
    const key = button.dataset.earlyResultClick;
    if (button.hasAttribute('data-early-result-once') && pending.includes(key)) {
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
      const settle = async (holds) => {
        const giveUp = Date.now() + 8000;
        while (main.isConnected && Date.now() < giveUp && holds()) {
          await new Promise((resolve) => setTimeout(resolve, 16));
        }
      };
      while (pending.length > 0) {
        if (!main.isConnected || modalOpen()) break;
        const key = pending.shift();
        let buttons = find(key);
        if (buttons.length === 1 && buttons[0].hasAttribute('data-early-result-fresh')) {
          await settle(() => main.hasAttribute('data-early-result-stale'));
          if (!main.isConnected || modalOpen()) break;
          buttons = find(key);
        }
        if (buttons.length === 1) {
          replaying = true;
          try {
            buttons[0].click();
          } finally {
            replaying = false;
          }
        }
        await new Promise((resolve) => setTimeout(resolve));
        await settle(() => document.querySelector('[data-early-result-hold]'));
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
