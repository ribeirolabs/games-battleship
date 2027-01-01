import { createRoot } from 'react-dom/client';
import '@fontsource/bowlby-one/latin-400.css';
import '@fontsource-variable/figtree/index.css';
import './style.css';
import { App } from './app.tsx';

createRoot(document.getElementById('root')!).render(<App />);
