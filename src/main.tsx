import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {MethodologyPage} from './components/MethodologyPage.tsx';
import {SimulatorPage} from './components/simulator/SimulatorPage.tsx';
import {AdminPage} from './components/AdminPage.tsx';
import {PrivacyPage} from './components/PrivacyPage.tsx';
import {RulesPage} from './components/community/RulesPage.tsx';
import {PostPage} from './components/community/PostPage.tsx';
import {StockPage} from './components/stock/StockPage.tsx';
import {resolveRoute} from './utils/route.ts';
import './index.css';

// Minimal routing (plan phase 5): the operator page has no link from the public UI; each
// stock has a full analysis page at /action/<SYMB>. Navigation between pages is a full load.
const route = resolveRoute(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {route.page === 'admin' ? <AdminPage /> : route.page === 'methodology' ? <MethodologyPage /> : route.page === 'privacy' ? <PrivacyPage /> : route.page === 'rules' ? <RulesPage /> : route.page === 'simulator' ? <SimulatorPage /> : route.page === 'stock' ? <StockPage symbol={route.symbol} /> : route.page === 'post' ? <PostPage id={route.id} /> : <App initialTab={route.page === 'community' ? 'COMMUNITY' : 'STOCKS'} />}
  </StrictMode>,
);
