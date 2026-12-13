import './index.css';
import { ThemeProvider } from '@mastra/playground-ui/components/ThemeProvider';
import { MastraReactProvider } from '@mastra/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './app';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient()}>
      <MastraReactProvider baseUrl={window.location.origin}>
        <ThemeProvider defaultTheme="system">
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </ThemeProvider>
      </MastraReactProvider>
    </QueryClientProvider>
  </StrictMode>,
);
