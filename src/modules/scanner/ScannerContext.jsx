import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { createScannerSocket, getScannerServerUrl } from './scannerSocket';

const ScannerContext = createContext(null);
const SESSION_STORAGE_KEY = 'invoicedesk_scanner_session_v1';

export function ScannerProvider({ children }) {
  const { notify } = useStore();
  const [isConnected, setIsConnected] = useState(false);
  const [isMobileConnected, setIsMobileConnected] = useState(false);
  const [activeSession, setActiveSession] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lastScannedItem, setLastScannedItem] = useState(null);

  const socketRef = useRef(null);
  const barcodeHandlerRef = useRef(null);

  const stopSession = useCallback(() => {
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    setActiveSession(null);
    setIsConnected(false);
    setIsMobileConnected(false);
    setShowModal(false);
    setLastScannedItem(null);
  }, []);

  const connectToSession = useCallback(
    (sessionData, { silent = false } = {}) => {
      if (!sessionData?.sessionId) return;

      if (socketRef.current) {
        socketRef.current.disconnect();
      }

      const socket = createScannerSocket();
      socketRef.current = socket;

      socket.on('connect', () => {
        setIsConnected(true);
        socket.emit('scanner:create', { sessionId: sessionData.sessionId });
      });

      socket.on('disconnect', () => {
        setIsConnected(false);
        setIsMobileConnected(false);
      });

      socket.on('scanner:connected', () => {
        setIsMobileConnected(true);
        setShowModal(false);
        if (!silent) {
          notify('Mobile scanner connected.', 'success');
        }
      });

      socket.on('scanner:disconnect', (payload) => {
        setIsMobileConnected(false);
        if (payload?.reason !== 'desktop_closed') {
          notify('Mobile scanner disconnected.', 'default');
        }
      });

      socket.on('scanner:barcode', async (data) => {
        let responsePayload;

        if (barcodeHandlerRef.current) {
          try {
            const result = await barcodeHandlerRef.current(data);
            responsePayload = {
              scanId: data.scanId,
              barcode: data.barcode,
              success: Boolean(result?.success),
              message: result?.message || '',
              productName: result?.productName || '',
              price: result?.price ?? null,
              qty: result?.qty ?? null,
              cartTotal: result?.cartTotal ?? null,
              itemCount: result?.itemCount ?? null,
              currencySymbol: result?.currencySymbol || '₹',
              mode: result?.mode || 'billing',
            };
          } catch (err) {
            responsePayload = {
              scanId: data.scanId,
              barcode: data.barcode,
              success: false,
              message: err?.message || 'Error processing scan',
            };
          }
        } else {
          const msg = 'Open Billing or Catalog to receive scans.';
          notify(msg, 'default');
          responsePayload = {
            scanId: data.scanId,
            barcode: data.barcode,
            success: false,
            message: msg,
          };
        }

        setLastScannedItem({
          barcode: data.barcode,
          success: responsePayload.success,
          message: responsePayload.message,
          productName: responsePayload.productName,
          timestamp: Date.now(),
        });

        if (socketRef.current?.connected) {
          socketRef.current.emit('scanner:result', responsePayload);
        }
      });

      socket.on('scanner:error', (err) => {
        if (!silent) {
          notify(err?.message || 'Scanner session expired.', 'error');
        }
        stopSession();
      });

      socket.connect();
    },
    [notify, stopSession]
  );

  // Restore active session on desktop reload within grace window
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.sessionId && parsed?.expiresAt && new Date(parsed.expiresAt) > new Date()) {
          setActiveSession(parsed);
          connectToSession(parsed, { silent: true });
        } else {
          sessionStorage.removeItem(SESSION_STORAGE_KEY);
        }
      }
    } catch {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, [connectToSession]);

  const registerBarcodeHandler = useCallback((handler) => {
    barcodeHandlerRef.current = handler;
  }, []);

  const startSession = useCallback(async () => {
    if (activeSession) {
      setShowModal(true);
      return;
    }
    setLoading(true);
    try {
      const serverUrl = getScannerServerUrl();
      const res = await fetch(`${serverUrl}/api/scanner/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        throw new Error('Scanner relay server is unavailable');
      }
      const json = await res.json();
      const sessionData = json.data;
      setActiveSession(sessionData);
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionData));
      connectToSession(sessionData);
      setShowModal(true);
    } catch (err) {
      notify(
        err?.message || 'Could not start mobile scanner session. Run via Vite dev/preview server.',
        'error'
      );
      setActiveSession(null);
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } finally {
      setLoading(false);
    }
  }, [activeSession, connectToSession, notify]);

  const value = useMemo(
    () => ({
      isConnected,
      isMobileConnected,
      activeSession,
      showModal,
      setShowModal,
      loading,
      lastScannedItem,
      startSession,
      stopSession,
      registerBarcodeHandler,
    }),
    [
      isConnected,
      isMobileConnected,
      activeSession,
      showModal,
      loading,
      lastScannedItem,
      startSession,
      stopSession,
      registerBarcodeHandler,
    ]
  );

  return <ScannerContext.Provider value={value}>{children}</ScannerContext.Provider>;
}

export function useScanner() {
  const ctx = useContext(ScannerContext);
  if (!ctx) {
    throw new Error('useScanner must be used inside ScannerProvider');
  }
  return ctx;
}
