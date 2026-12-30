/**
 * A promise that failed with nobody handling it (an async button whose error was not caught) is
 * reported in a bar the user can close; it no longer replaces the whole app with the "Renderer
 * error" screen (#54). The work on screen is kept.
 */
/** Keys and tokens are hidden from what is shown on screen (#54 review). */
export const redactSecrets = (text: string) => text
  .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9a-f]{16,}/gi, '[hidden key]')
  .replace(/\b(Bearer|Token|Basic|Key)\s+[A-Za-z0-9._~+\/=:-]{8,}/gi, '$1 [hidden]')
  .replace(/\b(x-goog-api-key|x-api-key|authorization)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[hidden]')
  .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s\/@:]+:[^\s\/@]+@/gi, '$1[hidden]@')
  .replace(/([?&](?:key|api_key|apikey|token|access_token|X-Amz-Signature|signature)=)[^&\s"']+/gi, '$1[hidden]')
  .replace(/\b((?:api|access|secret)[_-]?(?:key|token))("?\s*[:=]\s*["']?)[^\s"',}&]{8,}/gi, '$1$2[hidden]')
  .replace(/\bya29\.[\w.-]{16,}/g, '[hidden key]')
  .replace(/\b(AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|r8_[A-Za-z0-9]{16,}|fal_[A-Za-z0-9_-]{16,}|sk_[A-Za-z0-9_-]{16,}|key_[A-Za-z0-9_-]{16,})/g, '[hidden key]');

export const rejectionText = (reason: unknown): { message: string; detail: string } => {
  // A non-Error value is not dumped (it may be a request with headers): its message, else its type.
  const ownMessage = reason && typeof reason === 'object' && typeof (reason as { message?: unknown }).message === 'string'
    ? (reason as { message: string }).message
    : '';
  const message = reason instanceof Error
    ? reason.message || reason.name || 'Unknown error'
    : typeof reason === 'string' ? reason
    : ownMessage || `Unexpected ${reason === null ? 'null' : typeof reason} value (details in the console)`;
  const stack = reason instanceof Error && reason.stack ? reason.stack : '';
  // The first lines are enough to report it; a full minified stack fills the screen.
  const detail = redactSecrets(stack.split('\n').slice(0, 6).map((line) => line.slice(0, 300)).join('\n'));
  return { message: redactSecrets(message).slice(0, 600), detail };
};

const BAR_ID = 'unhandled-rejection-bar';

export const showRejectionBar = (reason: unknown, doc: Document = document) => {
  if (!doc.body) return;
  const { message, detail } = rejectionText(reason);
  let bar = doc.getElementById(BAR_ID);
  if (!bar) {
    bar = doc.createElement('div');
    bar.id = BAR_ID;
    bar.setAttribute('role', 'alert');
    bar.setAttribute('data-testid', 'unhandled-rejection-bar');
    Object.assign(bar.style, {
      position: 'fixed', left: '16px', right: '16px', bottom: '16px', zIndex: '9998',
      background: '#3b0d12', color: '#fde2e4', border: '1px solid #9f1239', borderRadius: '8px',
      padding: '10px 12px', fontFamily: 'ui-sans-serif, system-ui, sans-serif', fontSize: '12px',
      boxShadow: '0 8px 24px rgba(0,0,0,0.5)', display: 'flex', gap: '12px', alignItems: 'flex-start',
    } as Partial<CSSStyleDeclaration>);
    doc.body.appendChild(bar);
  }
  bar.textContent = '';
  const text = doc.createElement('div');
  text.style.flex = '1';
  text.style.whiteSpace = 'pre-wrap';
  text.style.maxHeight = '30vh';
  text.style.overflow = 'auto';
  const title = doc.createElement('strong');
  title.textContent = 'Something failed: ';
  text.appendChild(title);
  text.appendChild(doc.createTextNode(message));
  if (detail) {
    const more = doc.createElement('details');
    const summary = doc.createElement('summary');
    summary.textContent = 'Details';
    const pre = doc.createElement('pre');
    pre.style.whiteSpace = 'pre-wrap';
    pre.style.fontSize = '11px';
    pre.textContent = detail;
    more.appendChild(summary);
    more.appendChild(pre);
    text.appendChild(more);
  }
  const close = doc.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  close.setAttribute('data-testid', 'unhandled-rejection-bar.close');
  Object.assign(close.style, { background: 'transparent', color: '#fde2e4', border: '1px solid #fda4af', borderRadius: '4px', padding: '2px 8px', cursor: 'pointer' } as Partial<CSSStyleDeclaration>);
  close.addEventListener('click', () => bar?.remove());
  bar.appendChild(text);
  bar.appendChild(close);
};
