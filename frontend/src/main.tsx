import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './auth';
// Шрифты — только из пакета (@fontsource), без CDN: данные не покидают сервер.
// Onest — геометрический гротеск с кириллицей (400/500), Golos Text — фолбэк.
import '@fontsource/onest/400.css';
import '@fontsource/onest/500.css';
import '@fontsource/golos-text/400.css';
import '@fontsource/golos-text/500.css';
import './styles/theme.css';
// «Жидкое стекло» — последний слой стилей: он задаёт общий вид поверх темы.
import './styles/glass.css';
// Переключатель вкладок «жидкое стекло» — поверх остальных слоёв.
import './styles/liquid-switcher.css';
// Стекллянные линзы с SVG-преломлением — последний слой.
import './styles/glass-lens.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
