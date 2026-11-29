import { Component, StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

class StartupErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: Error) {
    return { message: error?.message || 'The app encountered an unexpected error.' };
  }

  componentDidCatch(error: Error) {
    console.error('PageVoice startup error:', error);
  }

  render() {
    if (this.state.message) {
      return (
        <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 28, boxSizing: 'border-box', background: '#101113', color: '#f1f0ed', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
          <section style={{ maxWidth: 440 }}>
            <h1>PageVoice could not start</h1>
            <p style={{ color: '#a9adb4', lineHeight: 1.6 }}>Something went wrong while opening the app.</p>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: '#d6b98c', fontSize: 12 }}>{this.state.message}</pre>
            <button onClick={() => location.reload()} style={{ padding: '11px 18px', border: 0, borderRadius: 9, background: '#d6b98c', color: '#171717', fontWeight: 700 }}>Reload PageVoice</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const mountPoint = document.getElementById('root');
if (!mountPoint) throw new Error('PageVoice could not find its app mount point.');

createRoot(mountPoint).render(
  <StrictMode>
    <StartupErrorBoundary>
      <App />
    </StartupErrorBoundary>
  </StrictMode>
);

document.getElementById('startup-fallback')?.remove();
