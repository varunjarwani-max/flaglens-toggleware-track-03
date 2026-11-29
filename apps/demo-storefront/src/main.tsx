import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DemoStorefrontApp } from './DemoStorefrontApp';
import '../../../src/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DemoStorefrontApp />
  </StrictMode>
);
