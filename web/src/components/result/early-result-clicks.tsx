// The server can paint result controls before the router installs React's
// event listeners. Keep the latest early intent for reversible result actions.
const captureEarlyResultClick = `(() => {
  const initialUrl = location.href;
  let pending;
  function capture(event) {
    if (location.href !== initialUrl) return;
    const button = event.target instanceof Element
      ? event.target.closest('button[data-early-result-click]')
      : null;
    if (!button || button.disabled || !event.isTrusted || event.defaultPrevented) return;
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    pending = button.dataset.earlyResultClick;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  window.addEventListener('click', capture, true);
  window.bbyFinishResultHydration = (main) => {
    window.removeEventListener('click', capture, true);
    delete window.bbyFinishResultHydration;
    if (!pending || location.href !== initialUrl) return;
    const button = main.querySelector('button[data-early-result-click="' + CSS.escape(pending) + '"]');
    button?.click();
  };
})();`;

export function EarlyResultClicks() {
  return <script id="early-result-clicks">{captureEarlyResultClick}</script>;
}
