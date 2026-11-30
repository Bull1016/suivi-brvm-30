import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AdminPage} from './components/AdminPage.tsx';
import './index.css';

// The operator page has no link from the public UI; it is served on /admin only.
const isAdminPage = window.location.pathname.replace(/\/+$/, '') === '/admin';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isAdminPage ? <AdminPage /> : <App />}
  </StrictMode>,
);
