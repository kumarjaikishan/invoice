import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider } from './context/StoreContext';
import { ScannerProvider } from './modules/scanner/ScannerContext';
import { ScannerModal } from './modules/scanner/ScannerModal';
import { Layout } from './components/Layout';
import BillingPage from './pages/BillingPage';

const CatalogPage = lazy(() => import('./pages/CatalogPage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const MobileScanner = lazy(() => import('./modules/scanner/MobileScanner'));

function PageFallback() {
  return (
    <div className="space-y-4 animate-pulse" aria-hidden="true">
      <div className="h-7 w-40 rounded-md bg-subtle" />
      <div className="h-64 rounded-lg border border-border bg-surface" />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <ScannerProvider>
        <BrowserRouter>
          <Routes>
            {/* Standalone full-screen mobile companion scanner */}
            <Route
              path="/mobile-scanner"
              element={
                <Suspense
                  fallback={
                    <div className="flex h-[100dvh] items-center justify-center bg-zinc-950 text-xs text-zinc-400">
                      Loading scanner...
                    </div>
                  }
                >
                  <MobileScanner />
                </Suspense>
              }
            />

            {/* Desktop app layout */}
            <Route element={<Layout />}>
              <Route index element={<BillingPage />} />
              <Route
                path="/catalog"
                element={
                  <Suspense fallback={<PageFallback />}>
                    <CatalogPage />
                  </Suspense>
                }
              />
              <Route
                path="/history"
                element={
                  <Suspense fallback={<PageFallback />}>
                    <HistoryPage />
                  </Suspense>
                }
              />
              <Route
                path="/settings"
                element={
                  <Suspense fallback={<PageFallback />}>
                    <SettingsPage />
                  </Suspense>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
          <ScannerModal />
        </BrowserRouter>
      </ScannerProvider>
    </StoreProvider>
  );
}
