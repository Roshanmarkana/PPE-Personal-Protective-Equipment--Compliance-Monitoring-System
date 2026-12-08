import React, { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import AppRoutes from './routes/AppRoutes';

import './css/variables.css';
import './css/main.css';
import './css/components.css';
import './css/pages.css';
import './css/responsive.css';

function App() {
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('safeguard_settings') || '{}');
      if (saved.isDarkMode) {
        document.documentElement.setAttribute('data-theme', 'dark');
      }
    } catch {
      // Ignore malformed settings
    }
  }, []);

  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;
