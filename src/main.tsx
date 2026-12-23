import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/noto-sans/greek-400.css';
import '@fontsource/noto-sans/latin-400.css';
import '@fontsource/noto-sans/greek-500.css';
import '@fontsource/noto-sans/latin-500.css';
import '@fontsource/noto-sans/greek-600.css';
import '@fontsource/noto-sans/latin-600.css';
import '@fontsource/noto-sans/greek-700.css';
import '@fontsource/noto-sans/latin-700.css';
import './index.css';
import { App } from './App';
import { applyTheme, useTheme } from './state/theme';
import { captureInstallPrompt } from './state/device';
import { startPlatform } from './platform/startup';

captureInstallPrompt();
startPlatform();

applyTheme(useTheme.getState().mode);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (useTheme.getState().mode === 'system') applyTheme('system');
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
