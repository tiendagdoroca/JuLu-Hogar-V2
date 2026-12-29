import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Block native iOS Safari pinch-to-zoom gestures across the entire app
const preventGestureZoom = (event: Event) => {
  event.preventDefault();
};
document.addEventListener('gesturestart', preventGestureZoom, {passive: false});
document.addEventListener('gesturechange', preventGestureZoom, {passive: false});

createRoot(document.getElementById('root')!).render(<App />);
