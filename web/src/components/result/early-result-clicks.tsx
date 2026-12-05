// The server can paint result controls before the router installs React's
// event listeners. Queue those early clicks and replay them in order once the
// result screen hydrates, so the final state matches what the user tapped.
// Capture stays on until the queue drains: a real click during the replay joins the end of the queue.
// A modal dialog or a detached screen stops the replay, and the queue is capped.
// Each key must be unique on the page. An ambiguous key replays nothing rather than the wrong card.
// `bby:early-clicks-replayed` fires on window once the replay ends.
export const captureEarlyResultClick = `(() => {
  const initialUrl = location.href;
  const limit = 64;
  const pending = [];
  let main = null;
  function capture(event) {
    if (main ? !main.isConnected : location.href !== initialUrl) return;
    if (pending.length >= limit) return;
    const button = event.target instanceof Element
      ? event.target.closest('button[data-early-result-click]')
      : null;
    if (!button || button.disabled || !event.isTrusted || event.defaultPrevented) return;
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    pending.push(button.dataset.earlyResultClick);
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  window.addEventListener('click', capture, true);
  window.bbyFinishResultHydration = async (target) => {
    delete window.bbyFinishResultHydration;
    if (location.href === initialUrl) {
      main = target;
      for (let i = 0; i < pending.length; i++) {
        if (!main.isConnected || document.querySelector('[data-slot="dialog-content"]')) break;
        const buttons = main.querySelectorAll('button[data-early-result-click="' + CSS.escape(pending[i]) + '"]');
        if (buttons.length === 1) buttons[0].click();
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
