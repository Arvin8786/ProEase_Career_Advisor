import './noRightClick';
import type { ComponentType } from 'react';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { AppUpdates } from './components/common/AppUpdates';

async function start() {
  let Root: ComponentType = App;
  // Development only: sample-data preview of the signed-in screens (see src/dev/DesignPreview.tsx).
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('preview')) {
    Root = (await import('./dev/DesignPreview')).default;
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppUpdates />
      <Root />
    </StrictMode>,
  );
}
void start();
