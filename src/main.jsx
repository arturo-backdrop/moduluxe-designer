import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles/global.css';

const root = createRoot(document.getElementById('root'));
// Dev-only preview of the brand templates (/?brandgallery=1). The flag is set by the dev preview build and `vite dev`; production builds drop it.
const showGallery = (import.meta.env.DEV || import.meta.env.VITE_BRAND_GALLERY) && new URLSearchParams(location.search).has('brandgallery');
if (showGallery) import('./brand/gallery/BrandGallery.jsx').then((m) => root.render(<m.default />));
else root.render(<React.StrictMode><App /></React.StrictMode>);
