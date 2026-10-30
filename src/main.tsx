import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans-condensed/500.css';
import '@fontsource/ibm-plex-sans-condensed/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles/app.css';
import App from './App';
import { ThumbStudio } from './scene/ThumbStudio';

async function boot() {
  // canvas textures draw text, so wait for the fonts first
  try {
    await Promise.all([
      document.fonts.load('600 20px "IBM Plex Mono"'),
      document.fonts.load('600 20px "IBM Plex Sans Condensed"'),
      document.fonts.load('500 20px "IBM Plex Sans"'),
    ]);
  } catch {
    /* fall back to system fonts */
  }
  const params = new URLSearchParams(location.search);
  const thumb = params.get('thumb');
  // no StrictMode: drei's <Html> labels mount their own React roots, and StrictMode's double
  // mount makes React log "synchronously unmount a root" errors for each label
  createRoot(document.getElementById('root')!).render(thumb ? <ThumbStudio hero={thumb} /> : <App />);
}

boot();
