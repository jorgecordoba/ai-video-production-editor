import { backend } from './backend/client.ts';
import { startHttpBackend } from './backend/httpAdapter.ts';
import { BackendQuestions } from './components/BackendQuestions';
import React from 'react';
import ReactDOM from 'react-dom/client';
import SplashHost from './splash/SplashHost';
import { showRejectionBar } from './utils/rejectionBar';
import { installMockKeys } from './utils/providerMode';

const renderFatalError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error && error.stack ? error.stack : '';

  let overlay = document.getElementById('fatal-error-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'fatal-error-overlay';
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.background = '#0b0f19';
    overlay.style.color = '#e5e7eb';
    overlay.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    overlay.style.padding = '24px';
    overlay.style.zIndex = '9999';
    overlay.style.whiteSpace = 'pre-wrap';
    overlay.style.overflow = 'auto';
    document.body.innerHTML = '';
    document.body.appendChild(overlay);
  }

  // The local server refused the page, or is not there: its words say what to do.
  overlay.textContent = error instanceof Error && error.name === 'NoBackend' ? message : `Renderer error:\n${message}\n\n${stack}`.trim();
};

// "ResizeObserver loop completed with undelivered notifications" (and the older "loop limit
// exceeded") is a browser warning, not a failure: the notifications are delivered next frame.
// It must not replace the whole app with the fatal overlay.
const BENIGN_ERROR = /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/;

window.addEventListener('error', (event) => {
  if (!event.error && BENIGN_ERROR.test(String(event.message || ''))) {
    console.warn(event.message);
    return;
  }
  renderFatalError(event.error || event.message);
});

// An async action that failed without a handler (#54): report it in a bar and keep the app.
window.addEventListener('unhandledrejection', (event) => {
  event.preventDefault();
  console.error('Unhandled rejection:', event.reason);
  showRejectionBar(event.reason);
});

// Windows + Electron: after a native alert/confirm/prompt, inputs and textareas stop taking the
// caret and keys until the window loses and regains focus. Refocus the window after each one.
const installNativeDialogRefocus = () => {
  const refocus = backend().window?.refocus;
  if (typeof refocus !== 'function') return;
  const wrap = <A extends unknown[], R>(original: (...args: A) => R) => (...args: A): R => {
    try {
      return original(...args);
    } finally {
      refocus();
    }
  };
  window.alert = wrap(window.alert.bind(window));
  window.confirm = wrap(window.confirm.bind(window));
  window.prompt = wrap(window.prompt.bind(window));
};

installNativeDialogRefocus();

const applyPlatformAttributes = () => {
  const root = document.documentElement;
  const ua = navigator.userAgent.toLowerCase();
  const isElectron = ua.includes(' electron/') || backend().kind === 'electron';
  const platform = ua.includes('mac') ? 'mac' : ua.includes('win') ? 'windows' : 'linux';
  root.dataset.runtime = isElectron ? 'electron' : 'web';
  root.dataset.platform = platform;
};

// The start animation gets its own small root so it shows before the (large) app
// module has loaded; the app loads and renders in parallel underneath.
const splashElement = document.createElement('div');
splashElement.id = 'splash-root';
document.body.appendChild(splashElement);
ReactDOM.createRoot(splashElement).render(<SplashHost />);

const rootElement = document.getElementById('root');
if (!rootElement) {
  renderFatalError('Could not find root element to mount to');
} else {
  const root = ReactDOM.createRoot(rootElement);
  // Let the splash paint its first frame before the app module is evaluated (about two frames).
  const painted = new Promise<void>((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => resolve())); setTimeout(resolve, 120); });
  // The page of the local server talks to it first: what the app loads asks for its backend.
  startHttpBackend()
    .then(() => {
      installMockKeys(Storage.prototype); // before the app reads its keys
      applyPlatformAttributes();
      const { consent, folders, session } = backend();
      if (consent) {
        const questions = document.createElement('div');
        document.body.appendChild(questions);
        ReactDOM.createRoot(questions).render(<BackendQuestions backend={{ consent, folders, session }} />);
      }
      return painted;
    })
    .then(() => import('./App'))
    .then(({ default: App }) => {
      root.render(
        <React.StrictMode>
          <App />
        </React.StrictMode>
      );
    })
    .catch(renderFatalError);
}
