import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { retireOfflineCaches, startOnlineMonitor } from './lib/online';
import { OnlineGate } from './components/OnlineGate';
import { AppProvider } from './state/AppContext';
import App from './App';
import './styles/theme.css';
import './styles/ui.css';
import './styles/layout.css';
import './styles/pages.css';
import './styles/print.css';

startOnlineMonitor();
retireOfflineCaches();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <OnlineGate>
        <AppProvider>
          <App />
        </AppProvider>
      </OnlineGate>
    </BrowserRouter>
  </React.StrictMode>
);
