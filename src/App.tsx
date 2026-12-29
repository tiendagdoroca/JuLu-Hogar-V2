import { useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FlyToTargetProvider, useFlyTo } from './components/FlyToTarget';
import { IntroGate } from './components/IntroGate';
import { AuthProvider } from './context/AuthContext';
import { OrderNotificationsProvider } from './context/OrderNotificationsContext';
import { ShopProvider } from './context/ShopContext';
import { AdminPage } from './pages/AdminPage';
import { OrdersPage } from './pages/OrdersPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { StorefrontPage } from './pages/StorefrontPage';
import { ADMIN_PATH } from './types/store';

function ScrollRestorationPolicy() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('scrollRestoration' in window.history)) {
      return;
    }
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);
  return null;
}

function FlyRouteWatcher() {
  const { pathname } = useLocation();
  const { resetAll } = useFlyTo();
  const isFirstRenderRef = useRef(true);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    resetAll();
  }, [pathname, resetAll]);

  return null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AuthProvider>
          <ShopProvider>
            <FlyToTargetProvider>
              <IntroGate>
                <BrowserRouter>
                  <OrderNotificationsProvider>
                    <ScrollRestorationPolicy />
                    <FlyRouteWatcher />
                    <Routes>
                      <Route path="/" element={<StorefrontPage />} />
                      <Route path="/producto/:slug" element={<ProductDetailPage />} />
                      <Route path="/mis-pedidos" element={<OrdersPage />} />
                      <Route path="/admin" element={<AdminPage />} />
                      <Route path={ADMIN_PATH} element={<AdminPage />} />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </OrderNotificationsProvider>
                </BrowserRouter>
              </IntroGate>
            </FlyToTargetProvider>
          </ShopProvider>
        </AuthProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
