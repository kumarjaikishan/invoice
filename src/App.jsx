import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider } from './context/StoreContext';
import { ScannerProvider } from './modules/scanner/ScannerContext';
import { ScannerModal } from './modules/scanner/ScannerModal';
import { Layout } from './components/Layout';
import BillingPage from './pages/BillingPage';
import CatalogPage from './pages/CatalogPage';
import HistoryPage from './pages/HistoryPage';
import SettingsPage from './pages/SettingsPage';

const MobileScanner = lazy(() => import('./modules/scanner/MobileScanner'));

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
              <Route path="/catalog" element={<CatalogPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
          <ScannerModal />
        </BrowserRouter>
      </ScannerProvider>
    </StoreProvider>
  );
}
