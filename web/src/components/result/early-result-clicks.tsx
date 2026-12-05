// The server can paint result controls before the router installs React's
// event listeners. Queue those early clicks and replay them in order once the
// result screen hydrates, so the final state matches what the user tapped.
// A modal dialog stops the replay: the user could not reach the controls behind it.
// Each key must be unique on the page. An ambiguous key replays nothing rather than the wrong card.
export const captureEarlyResultClick = `(() => {
  const initialUrl = location.href;
  const pending = [];
  function capture(event) {
    if (location.href !== initialUrl) return;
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
  window.bbyFinishResultHydration = async (main) => {
    window.removeEventListener('click', capture, true);
    delete window.bbyFinishResultHydration;
    if (location.href !== initialUrl) return;
    for (const key of pending) {
      if (document.querySelector('[data-slot="dialog-content"]')) return;
      const buttons = main.querySelectorAll('button[data-early-result-click="' + CSS.escape(key) + '"]');
      if (buttons.length === 1) buttons[0].click();
      await new Promise((resolve) => setTimeout(resolve));
    }
  };
})();`;

export function EarlyResultClicks() {
  return <script id="early-result-clicks">{captureEarlyResultClick}</script>;
}
