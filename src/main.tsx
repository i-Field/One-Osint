import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { clearAppCachesAndReload, registerServiceWorker } from './hooks/usePWA';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#0B0D10] text-[#F2F4F7] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-[#222730] bg-[#13161B] p-6 space-y-4">
            <h1 className="text-lg font-semibold">One OSINT — ошибка загрузки</h1>
            <p className="text-sm text-[#A6B0BF] leading-relaxed">
              Попробуйте сбросить кэш браузера / Service Worker и обновить страницу.
            </p>
            <pre className="p-3 rounded-xl bg-[#0B0D10] text-xs font-mono text-rose-400 overflow-x-auto">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => void clearAppCachesAndReload()}
              className="w-full min-h-[44px] rounded-xl bg-[#0EA5A4] hover:bg-[#0D9488] text-sm font-medium text-white cursor-pointer"
            >
              Сбросить кэш и перезагрузить
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function showBootFallback(message: string) {
  const rootEl = document.getElementById('root');
  if (!rootEl || rootEl.childNodes.length > 0) return;

  const wrap = document.createElement('div');
  wrap.className = 'min-h-dvh bg-[#0B0D10] text-[#F2F4F7] flex items-center justify-center p-6';

  const card = document.createElement('div');
  card.className = 'max-w-md w-full rounded-2xl border border-[#222730] bg-[#13161B] p-6 space-y-4';

  const title = document.createElement('h1');
  title.className = 'text-lg font-semibold';
  title.textContent = 'One OSINT — ошибка запуска';

  const pre = document.createElement('pre');
  pre.className = 'p-3 rounded-xl bg-[#0B0D10] text-xs font-mono text-rose-400 overflow-x-auto';
  pre.textContent = message;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'w-full min-h-[44px] rounded-xl bg-[#0EA5A4] text-sm font-medium text-white';
  btn.textContent = 'Сбросить кэш и перезагрузить';
  btn.addEventListener('click', () => void clearAppCachesAndReload());

  card.append(title, pre, btn);
  wrap.append(card);
  rootEl.append(wrap);
}

window.addEventListener('error', (event) => {
  showBootFallback(event.message || 'Runtime script error');
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
  showBootFallback(reason || 'Unhandled promise rejection');
});

registerServiceWorker();

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    createRoot(rootEl).render(
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    );
  } catch (err) {
    showBootFallback(err instanceof Error ? err.message : String(err));
  }
}
