import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { createScannerSocket, getScannerServerUrl } from './scannerSocket';
import {
  createPeer,
  detectDesktopTransport,
  generatePairCode,
  toPeerId,
} from './scannerP2P';

const ScannerContext = createContext(null);
const SESSION_STORAGE_KEY = 'invoicedesk_scanner_session_v1';
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const HEARTBEAT_CHECK_INTERVAL_MS = 2000;
const HEARTBEAT_TIMEOUT_MS = 7500;

export function ScannerProvider({ children }) {
  const { notify } = useStore();
  const [isConnected, setIsConnected] = useState(false);
  const [isMobileConnected, setIsMobileConnected] = useState(false);
  const [activeSession, setActiveSession] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lastScannedItem, setLastScannedItem] = useState(null);

  const socketRef = useRef(null);
  const peerRef = useRef(null);
  const connRef = useRef(null);
  const barcodeHandlerRef = useRef(null);
  const startingRef = useRef(false);
  const heartbeatWatchdogRef = useRef(null);
  const lastHeartbeatAtRef = useRef(0);
  const mobileConnectedRef = useRef(false);
  const pcDisconnectTimerRef = useRef(null);

  const clearWatchdog = useCallback(() => {
    if (heartbeatWatchdogRef.current) {
      clearInterval(heartbeatWatchdogRef.current);
      heartbeatWatchdogRef.current = null;
    }
    if (pcDisconnectTimerRef.current) {
      clearTimeout(pcDisconnectTimerRef.current);
      pcDisconnectTimerRef.current = null;
    }
  }, []);

  const markMobileConnected = useCallback(
    ({ silent = false } = {}) => {
      const wasConnected = mobileConnectedRef.current;
      mobileConnectedRef.current = true;
      lastHeartbeatAtRef.current = Date.now();
      setIsMobileConnected(true);
      setShowModal(false);
      if (!silent && !wasConnected) {
        notify('Mobile scanner connected.', 'success');
      }
    },
    [notify]
  );

  const markMobileDisconnected = useCallback(
    ({ silentToast = false } = {}) => {
      clearWatchdog();
      const wasConnected = mobileConnectedRef.current;
      mobileConnectedRef.current = false;
      setIsMobileConnected(false);
      if (!silentToast && wasConnected) {
        notify('Mobile scanner disconnected.', 'default');
      }
    },
    [clearWatchdog, notify]
  );

  const cleanupConnections = useCallback(() => {
    clearWatchdog();
    mobileConnectedRef.current = false;
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = null;
    }
    if (connRef.current) {
      const oldConn = connRef.current;
      connRef.current = null;
      try {
        oldConn.close();
      } catch {
        // Ignore close errors
      }
    }
    if (peerRef.current) {
      try {
        peerRef.current.destroy();
      } catch {
        // Ignore destroy errors
      }
      peerRef.current = null;
    }
  }, [clearWatchdog]);

  const stopSession = useCallback(() => {
    if (connRef.current && connRef.current.open) {
      try {
        connRef.current.send({ type: 'scanner:disconnect', reason: 'desktop_closed' });
      } catch {
        // Ignore
      }
    }
    cleanupConnections();
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    setActiveSession(null);
    setIsConnected(false);
    setIsMobileConnected(false);
    setShowModal(false);
    setLastScannedItem(null);
  }, [cleanupConnections]);

  const handleIncomingBarcode = useCallback(
    async (data, sendResult) => {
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

      sendResult(responsePayload);
    },
    [notify]
  );

  // --- Transport 1: Socket.IO Relay (Local Vite Dev / Custom Server) ---
  const connectRelaySession = useCallback(
    (sessionData, { silent = false } = {}) => {
      if (!sessionData?.sessionId) return;
      cleanupConnections();

      const socket = createScannerSocket();
      socketRef.current = socket;

      socket.on('connect', () => {
        setIsConnected(true);
        socket.emit('scanner:create', { sessionId: sessionData.sessionId });
      });

      socket.on('disconnect', () => {
        setIsConnected(false);
        markMobileDisconnected({ silentToast: true });
      });

      socket.on('scanner:connected', () => {
        markMobileConnected({ silent });
      });

      socket.on('scanner:disconnect', (payload) => {
        markMobileDisconnected({ silentToast: payload?.reason === 'desktop_closed' });
      });

      socket.on('scanner:barcode', (data) => {
        handleIncomingBarcode(data, (responsePayload) => {
          if (socketRef.current?.connected) {
            socketRef.current.emit('scanner:result', responsePayload);
          }
        });
      });

      socket.on('scanner:error', (err) => {
        if (!silent) notify(err?.message || 'Scanner session expired.', 'error');
        stopSession();
      });

      socket.connect();
    },
    [cleanupConnections, handleIncomingBarcode, markMobileConnected, markMobileDisconnected, notify, stopSession]
  );

  // --- Transport 2: Serverless WebRTC P2P via PeerJS (Cloudflare Pages / Static Hosts) ---
  const connectP2PSession = useCallback(
    (preferredCode = '', { silent = false, attempt = 0 } = {}) =>
      new Promise((resolve, reject) => {
        cleanupConnections();

        const pairCode = preferredCode || generatePairCode();
        const peerId = toPeerId(pairCode);
        const peer = createPeer(peerId);
        peerRef.current = peer;

        let settled = false;

        const finishOpen = () => {
          const sessionData = {
            mode: 'p2p',
            sessionId: peerId,
            scannerToken: pairCode,
            pairCode,
            expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
            localIp: null,
          };
          setActiveSession(sessionData);
          sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionData));
          setIsConnected(true);
          if (!settled) {
            settled = true;
            resolve(sessionData);
          }
        };

        peer.on('open', () => {
          finishOpen();
        });

        peer.on('connection', (conn) => {
          // Replace any older mobile connection cleanly without triggering a stale disconnect toast
          clearWatchdog();
          if (connRef.current && connRef.current !== conn) {
            const oldConn = connRef.current;
            connRef.current = null;
            try {
              oldConn.close();
            } catch {
              // Ignore
            }
          }
          connRef.current = conn;
          let pcCleanup = null;

          const detachPcListeners = () => {
            if (pcCleanup) {
              pcCleanup();
              pcCleanup = null;
            }
          };

          const handleDeadConnection = () => {
            if (connRef.current !== conn) return;
            detachPcListeners();
            connRef.current = null;
            try {
              conn.close();
            } catch {
              // Ignore
            }
            markMobileDisconnected();
          };

          const startWatchdog = () => {
            clearWatchdog();
            lastHeartbeatAtRef.current = Date.now();
            heartbeatWatchdogRef.current = setInterval(() => {
              if (connRef.current !== conn) {
                clearWatchdog();
                return;
              }
              const dcState = conn.dataChannel?.readyState;
              const pcState = conn.peerConnection?.connectionState;
              const iceState = conn.peerConnection?.iceConnectionState;
              const timedOut =
                Date.now() - lastHeartbeatAtRef.current > HEARTBEAT_TIMEOUT_MS;

              if (
                dcState === 'closed' ||
                dcState === 'closing' ||
                pcState === 'failed' ||
                pcState === 'closed' ||
                iceState === 'failed' ||
                iceState === 'closed' ||
                timedOut
              ) {
                handleDeadConnection();
                return;
              }

              if (conn.open) {
                try {
                  conn.send({ type: 'ping', ts: Date.now() });
                } catch {
                  handleDeadConnection();
                }
              }
            }, HEARTBEAT_CHECK_INTERVAL_MS);
          };

          const attachPcListeners = () => {
            detachPcListeners();
            const pc = conn.peerConnection;
            if (!pc) return;
            const onStateChange = () => {
              if (connRef.current !== conn) return;
              const cState = pc.connectionState;
              const iState = pc.iceConnectionState;
              if (cState === 'failed' || cState === 'closed' || iState === 'failed' || iState === 'closed') {
                handleDeadConnection();
              } else if (cState === 'disconnected' || iState === 'disconnected') {
                // Short grace window for transient Wi-Fi switch; drop immediately if it stays disconnected
                if (!pcDisconnectTimerRef.current) {
                  pcDisconnectTimerRef.current = setTimeout(() => {
                    pcDisconnectTimerRef.current = null;
                    if (connRef.current !== conn) return;
                    if (
                      pc.connectionState !== 'connected' &&
                      pc.iceConnectionState !== 'connected' &&
                      pc.iceConnectionState !== 'completed'
                    ) {
                      handleDeadConnection();
                    }
                  }, 2500);
                }
              } else if (cState === 'connected' || iState === 'connected' || iState === 'completed') {
                if (pcDisconnectTimerRef.current) {
                  clearTimeout(pcDisconnectTimerRef.current);
                  pcDisconnectTimerRef.current = null;
                }
              }
            };
            pc.addEventListener('connectionstatechange', onStateChange);
            pc.addEventListener('iceconnectionstatechange', onStateChange);
            pcCleanup = () => {
              pc.removeEventListener('connectionstatechange', onStateChange);
              pc.removeEventListener('iceconnectionstatechange', onStateChange);
            };
          };

          const markConnected = () => {
            if (connRef.current !== conn) return;
            markMobileConnected({ silent });
            attachPcListeners();
            startWatchdog();
            try {
              conn.send({ type: 'scanner:connected', mode: 'p2p' });
              conn.send({ type: 'scanner:desktop_status', status: 'online' });
            } catch {
              // Ignore
            }
          };

          if (conn.open) {
            markConnected();
          } else {
            conn.on('open', markConnected);
          }

          conn.on('data', (msg) => {
            if (connRef.current !== conn) return;
            if (!msg || typeof msg !== 'object') return;

            lastHeartbeatAtRef.current = Date.now();

            if (msg.type === 'pong') return;

            if (msg.type === 'ping') {
              try {
                conn.send({ type: 'pong', ts: Date.now() });
              } catch {
                // Ignore
              }
              return;
            }

            if (msg.type === 'scanner:leave') {
              handleDeadConnection();
              return;
            }

            if (msg.type === 'barcodeDetected') {
              const payload = msg.payload || {};
              const rawBarcode =
                typeof payload.barcode === 'string' ? payload.barcode.trim() : '';
              if (!rawBarcode || rawBarcode.length > 256) {
                try {
                  conn.send({
                    type: 'scanner:ack',
                    scanId: payload.scanId,
                    ok: false,
                    message: 'Invalid barcode payload',
                  });
                } catch {
                  // Ignore
                }
                return;
              }

              try {
                conn.send({ type: 'scanner:ack', scanId: payload.scanId, ok: true });
              } catch {
                // Ignore
              }

              handleIncomingBarcode(
                {
                  scanId: payload.scanId,
                  barcode: rawBarcode,
                  format: payload.format,
                  action: payload.action === 'decrement' ? 'decrement' : 'add',
                  timestamp: Number(payload.timestamp) || Date.now(),
                },
                (responsePayload) => {
                  if (conn.open) {
                    try {
                      conn.send({ type: 'scanner:result', payload: responsePayload });
                    } catch {
                      // Ignore
                    }
                  }
                }
              );
            }
          });

          conn.on('close', () => {
            if (connRef.current === conn) {
              detachPcListeners();
              connRef.current = null;
              markMobileDisconnected();
            }
          });

          conn.on('error', () => {
            if (connRef.current === conn) {
              detachPcListeners();
              connRef.current = null;
              markMobileDisconnected();
            }
          });
        });

        peer.on('disconnected', () => {
          setIsConnected(false);
          if (peerRef.current === peer && !peer.destroyed) {
            try {
              peer.reconnect();
            } catch {
              // Ignore
            }
          }
        });

        peer.on('error', (err) => {
          if (err?.type === 'unavailable-id' && attempt < 5) {
            // Retry with a fresh 6-digit code
            connectP2PSession('', { silent, attempt: attempt + 1 })
              .then(resolve)
              .catch(reject);
            return;
          }
          if (!settled) {
            settled = true;
            reject(
              new Error(
                err?.type === 'network' || err?.type === 'server-error'
                  ? 'Could not reach PeerJS signaling server. Check your internet connection.'
                  : err?.message || 'Could not start P2P scanner session.'
              )
            );
          } else if (!silent) {
            notify('Scanner connection hiccup — retrying...', 'default');
          }
        });
      }),
    [cleanupConnections, clearWatchdog, handleIncomingBarcode, markMobileConnected, markMobileDisconnected, notify]
  );

  // Restore active session on desktop reload
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.sessionId && parsed?.expiresAt && new Date(parsed.expiresAt) > new Date()) {
          setActiveSession(parsed);
          if (parsed.mode === 'p2p') {
            connectP2PSession(parsed.pairCode, { silent: true }).catch(() => {
              sessionStorage.removeItem(SESSION_STORAGE_KEY);
              setActiveSession(null);
            });
          } else {
            connectRelaySession(parsed, { silent: true });
          }
        } else {
          sessionStorage.removeItem(SESSION_STORAGE_KEY);
        }
      }
    } catch {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }

    return () => {
      cleanupConnections();
    };
  }, [cleanupConnections, connectP2PSession, connectRelaySession]);

  const registerBarcodeHandler = useCallback((handler) => {
    barcodeHandlerRef.current = handler;
  }, []);

  const startSession = useCallback(async () => {
    if (activeSession) {
      setShowModal(true);
      return;
    }
    if (startingRef.current) return;
    startingRef.current = true;
    setLoading(true);

    try {
      const serverUrl = getScannerServerUrl();
      const transport = await detectDesktopTransport(serverUrl);

      if (transport.mode === 'relay') {
        const res = await fetch(`${serverUrl}/api/scanner/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          throw new Error('Relay unavailable');
        }
        const json = await res.json();
        const sessionData = { ...json.data, mode: 'relay' };
        setActiveSession(sessionData);
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sessionData));
        connectRelaySession(sessionData);
        setShowModal(true);
      } else {
        await connectP2PSession('');
        setShowModal(true);
      }
    } catch (err) {
      // Final fallback to P2P if relay failed unexpectedly
      try {
        await connectP2PSession('');
        setShowModal(true);
      } catch (p2pErr) {
        notify(
          p2pErr?.message || err?.message || 'Could not start mobile scanner session.',
          'error'
        );
        setActiveSession(null);
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } finally {
      startingRef.current = false;
      setLoading(false);
    }
  }, [activeSession, connectP2PSession, connectRelaySession, notify]);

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
