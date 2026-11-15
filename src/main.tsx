import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { AppUpdates } from './components/common/AppUpdates';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppUpdates />
    <App />
  </StrictMode>,
);
