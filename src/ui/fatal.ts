/**
 * Full-screen fatal message (specs/07): a failure must never leave a blank or
 * silently frozen page. Used for boot failures and as the loop's last resort.
 */
export function showFatal(message: string): void {
  const el = document.createElement('div');
  el.style.cssText = [
    'position:fixed',
    'inset:0',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:32px',
    'background:#14101a',
    'color:#ffd9a0',
    'font:16px/1.6 system-ui,sans-serif',
    'text-align:center',
    'z-index:2000',
  ].join(';');
  el.textContent = message;
  document.body.appendChild(el);
}
