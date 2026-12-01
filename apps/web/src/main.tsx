import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/standard.css';
import 'tldraw/tldraw.css';
import './styles/linear-tokens.css';
import './styles/tokens.css';
import './styles/index.css';
import './styles/ideation.css';
import { App } from './App';
import { applyStoredTheme } from './ui/theme';

applyStoredTheme();
const root = document.getElementById('root');
if (!root) throw new Error('Missing app root');
createRoot(root).render(<StrictMode><App /></StrictMode>);
