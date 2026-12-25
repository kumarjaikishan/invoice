import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import zxingWasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import {
  LuCamera,
  LuChevronDown,
  LuChevronUp,
  LuCircleAlert,
  LuCircleCheck,
  LuFlashlight,
  LuMinus,
  LuPause,
  LuPlay,
  LuPlus,
  LuPower,
  LuRefreshCw,
  LuScanBarcode,
  LuZoomIn,
} from 'react-icons/lu';
import { getScannerServerUrl } from './scannerSocket';
import {
  createPeer,
  hasCustomRelayUrl,
  normalizePairCode,
  toPeerId,
} from './scannerP2P';
import { formatCurrency } from '../../utils/format';

// Bundle local WASM binary so barcode decoding works completely offline on LAN Wi-Fi
prepareZXingModule({
  overrides: {
    locateFile: (path, prefix) => (path.endsWith('.wasm') ? zxingWasmUrl : prefix + path),
  },
});

const SUPPORTED_ZXING_FORMATS = [
  'QRCode',
  'MicroQRCode',
  'DataMatrix',
  'Aztec',
  'EAN13',
  'EAN8',
  'UPCA',
  'UPCE',
  'Code128',
  'Code39',
  'Code93',
  'ITF',
  'Codabar',
];

const NATIVE_FORMATS = [
  'qr_code',
  'micro_qr_code',
  'data_matrix',
  'aztec',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'code_93',
  'itf',
  'codabar',
];

const PREFERRED_CAMERA_STORAGE_KEY = 'invoicedesk_preferred_camera_id';
const DUPLICATE_COOLDOWN_MS = 1800;

let sharedAudioCtx = null;
const getAudioContext = () => {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
};

const playTone = (frequency = 1040, duration = 0.1, type = 'sine', volume = 0.2) => {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = type;
    osc.frequency.value = frequency;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.linearRampToValueAtTime(0.001, now + duration);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  } catch {
    // Ignore audio errors on muted/locked devices
  }
};

const scoreRearCamera = (label = '') => {
  const lower = label.toLowerCase();
  let score = 0;
  if (/back|rear|environment/.test(lower)) score += 50;
  if (/front|user|selfie|facetime/.test(lower)) score -= 100;
  if (/ultra|0\.5|0\.6|macro|tele|depth|tof|ir/.test(lower)) score -= 40;
  if (/wide|main|camera2 0|camera 0/.test(lower)) score += 15;
  return score;
};

export default function MobileScanner() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('session') || '';
  const urlMode = searchParams.get('mode');
  const transportMode =
    urlMode === 'relay' || urlMode === 'p2p'
      ? urlMode
      : hasCustomRelayUrl() || import.meta.env.DEV
      ? 'relay'
      : 'p2p';

  // Manual 6-digit code entry state (when opened without ?session=...)
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairError, setPairError] = useState('');
  const [resolvingCode, setResolvingCode] = useState(false);

  // Connection & session state
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [desktopStatus, setDesktopStatus] = useState('online');
  const [sessionError, setSessionError] = useState('');
  const [queuedCount, setQueuedCount] = useState(0);
  const [manualTestCode, setManualTestCode] = useState('');

  // Camera & scanner state
  const [cameras, setCameras] = useState([]);
  const [activeCameraId, setActiveCameraId] = useState('');
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState(null);
  const [zoomValue, setZoomValue] = useState(1);
  const [cameraError, setCameraError] = useState('');
  const [isSecure, setIsSecure] = useState(true);
  const [scanMode, setScanMode] = useState('auto'); // 'auto' | 'single'
  const [isPaused, setIsPaused] = useState(false);
  const [engineLabel, setEngineLabel] = useState('ZXing-C++ WASM');
  const [focusRing, setFocusRing] = useState(null);
  const [scanSuccessPulse, setScanSuccessPulse] = useState(false);

  // Scan feedback state
  const [lastScanResult, setLastScanResult] = useState(null);
  const [scanCount, setScanCount] = useState(0);
  const [liveCartTotal, setLiveCartTotal] = useState(null);
  const [liveCurrency, setLiveCurrency] = useState('₹');
  const [recentScans, setRecentScans] = useState([]);
  const [showLogs, setShowLogs] = useState(false);
  const [debugLogs, setDebugLogs] = useState([]);
  const [lensNotice, setLensNotice] = useState('');

  // Refs
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const activeStreamRef = useRef(null);
  const socketRef = useRef(null);
  const peerRef = useRef(null);
  const connRef = useRef(null);
  const heartbeatRef = useRef(null);
  const rafRef = useRef(null);
  const isDecodingRef = useRef(false);
  const lastWasmRunRef = useRef(0);
  const frameCounterRef = useRef(0);
  const nativeDetectorRef = useRef(null);
  const wakeLockRef = useRef(null);
  const lastScanRef = useRef({ barcode: '', timestamp: 0 });
  const pendingQueueRef = useRef([]);
  const isPausedRef = useRef(false);
  const scanModeRef = useRef('auto');
  const pulseTimeoutRef = useRef(null);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    scanModeRef.current = scanMode;
  }, [scanMode]);

  const addDebugLog = useCallback((msg) => {
    setDebugLogs((prev) => [...prev.slice(-14), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  }, []);

  useEffect(() => {
    const secure =
      window.isSecureContext ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';
    setIsSecure(secure);
  }, []);

  // Lock page scroll & match dark background so mobile browsers never show white gaps or scroll the header off-screen
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlBg = html.style.backgroundColor;
    const prevBodyBg = body.style.backgroundColor;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverscroll = body.style.overscrollBehavior;

    html.style.backgroundColor = '#09090b';
    body.style.backgroundColor = '#09090b';
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overscrollBehavior = 'none';

    return () => {
      html.style.backgroundColor = prevHtmlBg;
      body.style.backgroundColor = prevBodyBg;
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, []);

  const handleResolvePairCode = async (e) => {
    e.preventDefault();
    const digits = normalizePairCode(pairCodeInput);
    if (digits.length !== 6) {
      setPairError('Enter the 6-digit pairing code shown on your desktop.');
      return;
    }
    setResolvingCode(true);
    setPairError('');
    try {
      if (hasCustomRelayUrl() || import.meta.env.DEV) {
        try {
          const serverUrl = getScannerServerUrl();
          const res = await fetch(`${serverUrl}/api/scanner/resolve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pairCode: digits }),
          });
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('application/json')) {
            const json = await res.json();
            if (json?.data?.scannerToken) {
              setSearchParams({ session: json.data.scannerToken, mode: 'relay' });
              return;
            }
          }
        } catch {
          // Fall through to serverless P2P
        }
      }
      // Serverless P2P mode (Cloudflare Pages, Netlify, Vercel, etc.)
      setSearchParams({ session: digits, mode: 'p2p' });
    } finally {
      setResolvingCode(false);
    }
  };

  const handleServerResult = useCallback(
    (data) => {
      addDebugLog(`Result: ${data.success ? 'OK' : 'ERR'} — ${data.message}`);
      if (data.currencySymbol) setLiveCurrency(data.currencySymbol);
      if (typeof data.cartTotal === 'number') setLiveCartTotal(data.cartTotal);

      setLastScanResult({
        barcode: data.barcode,
        status: data.success ? 'success' : 'error',
        message: data.message,
        productName: data.productName || '',
        price: data.price ?? null,
        qty: data.qty ?? null,
        mode: data.mode || 'billing',
      });

      if (data.success) {
        if (typeof data.itemCount === 'number') {
          setScanCount(data.itemCount);
        } else {
          setScanCount((c) => c + 1);
        }
        setRecentScans((prev) => [
          {
            barcode: data.barcode,
            label: data.productName || data.barcode,
            success: true,
            ts: Date.now(),
          },
          ...prev.filter((item) => item.barcode !== data.barcode).slice(0, 3),
        ]);
      } else {
        setRecentScans((prev) => [
          {
            barcode: data.barcode,
            label: data.barcode,
            success: false,
            ts: Date.now(),
          },
          ...prev.filter((item) => item.barcode !== data.barcode).slice(0, 3),
        ]);
        playTone(230, 0.2, 'sawtooth', 0.22);
        if ('vibrate' in navigator) navigator.vibrate([80, 50, 80]);
      }
    },
    [addDebugLog]
  );

  const flushPendingQueue = useCallback(() => {
    if (pendingQueueRef.current.length === 0) return;

    if (transportMode === 'p2p') {
      const conn = connRef.current;
      if (!conn || !conn.open) return;
      const items = [...pendingQueueRef.current];
      pendingQueueRef.current = [];
      setQueuedCount(0);
      items.forEach((item) => {
        addDebugLog(`Flushing queued scan (P2P): ${item.barcode}`);
        try {
          conn.send({ type: 'barcodeDetected', payload: item });
        } catch {
          pendingQueueRef.current.push(item);
          setQueuedCount(pendingQueueRef.current.length);
        }
      });
      return;
    }

    const activeSocket = socketRef.current;
    if (!activeSocket || !activeSocket.connected) return;
    const items = [...pendingQueueRef.current];
    pendingQueueRef.current = [];
    setQueuedCount(0);

    items.forEach((item) => {
      addDebugLog(`Flushing queued scan: ${item.barcode}`);
      activeSocket.emit('barcodeDetected', item, (ack) => {
        if (!ack?.ok) {
          addDebugLog(`Queued scan rejected: ${ack?.message || 'Error'}`);
        }
      });
    });
  }, [addDebugLog, transportMode]);

  // Connection lifecycle: supports both serverless P2P (PeerJS) and Socket.IO relay
  useEffect(() => {
    if (!token) return;

    if (transportMode === 'p2p') {
      let cancelled = false;
      let reconnectTimer = null;
      const targetPeerId = toPeerId(token);

      addDebugLog(`Starting P2P link to ${targetPeerId}`);
      setConnectionStatus('connecting');
      setSessionError('');

      const peer = createPeer();
      peerRef.current = peer;

      const connectToDesktop = () => {
        if (cancelled || peer.destroyed || !peer.open) return;
        if (connRef.current && connRef.current.open) return;

        addDebugLog('Opening WebRTC data channel...');
        const conn = peer.connect(targetPeerId, { reliable: true });
        connRef.current = conn;

        conn.on('open', () => {
          if (cancelled) return;
          setConnectionStatus('connected');
          setDesktopStatus('online');
          setSessionError('');
          addDebugLog('P2P connected directly to desktop');
          flushPendingQueue();

          const pc = conn.peerConnection;
          if (pc) {
            pc.addEventListener('connectionstatechange', () => {
              if (cancelled || connRef.current !== conn) return;
              if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                setConnectionStatus('disconnected');
                clearInterval(heartbeatRef.current);
              }
            });
          }

          clearInterval(heartbeatRef.current);
          heartbeatRef.current = setInterval(() => {
            if (conn.open) {
              try {
                conn.send({ type: 'ping', ts: Date.now() });
              } catch {
                // Ignore
              }
            }
          }, 2500);
        });

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'pong') return;
          if (msg.type === 'ping') {
            if (conn.open) {
              try {
                conn.send({ type: 'pong', ts: Date.now() });
              } catch {
                // Ignore
              }
            }
            return;
          }
          if (msg.type === 'scanner:connected') {
            setDesktopStatus('online');
            flushPendingQueue();
            return;
          }
          if (msg.type === 'scanner:desktop_status') {
            setDesktopStatus(msg.status || 'online');
            return;
          }
          if (msg.type === 'scanner:disconnect') {
            setSessionError('Desktop closed this session. Scan the new QR code to reconnect.');
            setConnectionStatus('disconnected');
            return;
          }
          if (msg.type === 'scanner:ack' && !msg.ok) {
            setLastScanResult((prev) => ({
              barcode: prev?.barcode || '',
              status: 'error',
              message: msg.message || 'Failed to deliver scan',
            }));
            return;
          }
          if (msg.type === 'scanner:result' && msg.payload) {
            handleServerResult(msg.payload);
          }
        });

        conn.on('close', () => {
          clearInterval(heartbeatRef.current);
          if (connRef.current === conn) connRef.current = null;
          if (cancelled) return;
          setConnectionStatus('disconnected');
          addDebugLog('P2P channel closed — retrying...');
          reconnectTimer = setTimeout(connectToDesktop, 2000);
        });

        conn.on('error', (err) => {
          addDebugLog(`P2P channel error: ${err?.message || err?.type || 'unknown'}`);
        });
      };

      peer.on('open', () => {
        if (cancelled) return;
        addDebugLog('Signaling ready');
        connectToDesktop();
      });

      peer.on('disconnected', () => {
        if (cancelled || peer.destroyed) return;
        setConnectionStatus('disconnected');
        addDebugLog('Signaling disconnected — reconnecting...');
        try {
          peer.reconnect();
        } catch {
          // Ignore
        }
      });

      peer.on('error', (err) => {
        if (cancelled) return;
        if (err?.type === 'peer-unavailable') {
          setConnectionStatus('disconnected');
          setSessionError(
            'Desktop session not found or expired. Make sure InvoiceDesk is open with Connect Phone active.'
          );
          addDebugLog('Peer unavailable — waiting to retry');
          clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(connectToDesktop, 3500);
          return;
        }
        addDebugLog(`P2P error: ${err?.type || err?.message || 'unknown'}`);
      });

      const sendLeaveP2P = () => {
        const activeConn = connRef.current;
        if (activeConn && activeConn.open) {
          try {
            activeConn.send({ type: 'scanner:leave' });
          } catch {
            // Ignore
          }
        }
      };

      const handlePageHide = () => {
        sendLeaveP2P();
        if (connRef.current) {
          try {
            connRef.current.close();
          } catch {
            // Ignore
          }
        }
      };

      const handlePageShow = (e) => {
        if (e.persisted && !cancelled) {
          connectToDesktop();
        }
      };

      window.addEventListener('pagehide', handlePageHide);
      window.addEventListener('beforeunload', sendLeaveP2P);
      window.addEventListener('pageshow', handlePageShow);

      return () => {
        cancelled = true;
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('beforeunload', sendLeaveP2P);
        window.removeEventListener('pageshow', handlePageShow);
        clearTimeout(reconnectTimer);
        clearInterval(heartbeatRef.current);
        sendLeaveP2P();
        if (connRef.current) {
          try {
            connRef.current.close();
          } catch {
            // Ignore
          }
          connRef.current = null;
        }
        try {
          peer.destroy();
        } catch {
          // Ignore
        }
        peerRef.current = null;
      };
    }

    const serverUrl = getScannerServerUrl();
    addDebugLog(`Connecting to ${serverUrl}/scanner`);
    const socket = io(`${serverUrl}/scanner`, {
      path: '/api/socket.io',
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 15000,
      transports: ['polling', 'websocket'],
    });

    socket.on('connect', () => {
      setConnectionStatus('connected');
      setSessionError('');
      addDebugLog('Socket connected, joining session');
      socket.emit('joinSession', { token });
    });

    socket.on('connect_error', (err) => {
      addDebugLog(`Socket error: ${err?.message || 'unknown'}`);
    });

    socket.on('scanner:connected', () => {
      flushPendingQueue();
    });

    socket.on('scanner:desktop_status', (payload) => {
      setDesktopStatus(payload?.status || 'online');
      addDebugLog(`Desktop status: ${payload?.status}`);
    });

    socket.on('scanner:disconnect', (payload) => {
      if (payload?.reason === 'desktop_closed') {
        setSessionError('Desktop closed this session. Scan the new QR code to reconnect.');
        setConnectionStatus('disconnected');
      }
    });

    socket.on('disconnect', () => {
      setConnectionStatus('disconnected');
      addDebugLog('Disconnected (retrying...)');
    });

    socket.on('scanner:error', (err) => {
      setSessionError(err?.message || 'Pairing error');
      addDebugLog(`Session error: ${err?.message || 'error'}`);
    });

    socket.on('scanner:result', handleServerResult);

    socketRef.current = socket;

    const sendLeaveRelay = () => {
      if (socket.connected) {
        socket.emit('scanner:leave');
      }
    };

    window.addEventListener('pagehide', sendLeaveRelay);
    window.addEventListener('beforeunload', sendLeaveRelay);

    return () => {
      window.removeEventListener('pagehide', sendLeaveRelay);
      window.removeEventListener('beforeunload', sendLeaveRelay);
      sendLeaveRelay();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, transportMode, addDebugLog, flushPendingQueue, handleServerResult]);

  const emitBarcodeScan = useCallback(
    (rawBarcode, format = '', { bypassCooldown = false, action = 'add' } = {}) => {
      const barcode = String(rawBarcode || '').trim();
      if (!barcode) return;

      const now = Date.now();
      const last = lastScanRef.current;

      if (!bypassCooldown && last.barcode === barcode && now - last.timestamp < DUPLICATE_COOLDOWN_MS) {
        return;
      }

      lastScanRef.current = { barcode, timestamp: now };
      const scanId = `${now}-${Math.random().toString(36).slice(2, 7)}`;

      playTone(action === 'decrement' ? 540 : 1040, 0.09, 'sine', 0.2);
      if ('vibrate' in navigator) {
        navigator.vibrate(action === 'decrement' ? 40 : 75);
      }

      setScanSuccessPulse(true);
      clearTimeout(pulseTimeoutRef.current);
      pulseTimeoutRef.current = setTimeout(() => setScanSuccessPulse(false), 360);

      if (action === 'add' && scanModeRef.current === 'single') {
        setIsPaused(true);
      }

      setLastScanResult((prev) => ({
        barcode,
        status: 'sending',
        message: action === 'decrement' ? 'Removing 1 unit...' : 'Checking product on POS...',
        productName: prev?.barcode === barcode ? prev.productName : '',
        price: prev?.barcode === barcode ? prev.price : null,
        qty: prev?.barcode === barcode ? prev.qty : null,
      }));

      addDebugLog(`${action === 'decrement' ? 'UNDO' : 'SCAN'} [${format || 'code'}]: ${barcode}`);

      const payload = { scanId, barcode, format, action, timestamp: now };

      if (transportMode === 'p2p') {
        const conn = connRef.current;
        if (conn && conn.open) {
          try {
            conn.send({ type: 'barcodeDetected', payload });
          } catch {
            pendingQueueRef.current.push(payload);
            setQueuedCount(pendingQueueRef.current.length);
            setLastScanResult({
              barcode,
              status: 'sending',
              message: 'Queued offline — will sync automatically on reconnect',
            });
          }
        } else {
          pendingQueueRef.current.push(payload);
          setQueuedCount(pendingQueueRef.current.length);
          setLastScanResult({
            barcode,
            status: 'sending',
            message: 'Queued offline — will sync automatically on reconnect',
          });
        }
        return;
      }

      const activeSocket = socketRef.current;

      if (activeSocket && activeSocket.connected) {
        activeSocket.emit('barcodeDetected', payload, (ack) => {
          if (ack && !ack.ok) {
            setLastScanResult({
              barcode,
              status: 'error',
              message: ack.message || 'Failed to deliver scan',
            });
          }
        });
      } else {
        pendingQueueRef.current.push(payload);
        setQueuedCount(pendingQueueRef.current.length);
        setLastScanResult({
          barcode,
          status: 'sending',
          message: 'Queued offline — will sync automatically on reconnect',
        });
      }
    },
    [addDebugLog, transportMode]
  );

  const startDecodingLoop = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }

    if (!nativeDetectorRef.current && typeof window.BarcodeDetector === 'function') {
      try {
        nativeDetectorRef.current = new window.BarcodeDetector({ formats: NATIVE_FORMATS });
        setEngineLabel('Hybrid Native + ZXing-C++');
      } catch {
        nativeDetectorRef.current = null;
        setEngineLabel('ZXing-C++ WASM');
      }
    } else if (!nativeDetectorRef.current) {
      setEngineLabel('ZXing-C++ WASM');
    }

    const tick = async () => {
      rafRef.current = requestAnimationFrame(tick);

      const video = videoRef.current;
      if (
        !video ||
        video.paused ||
        video.ended ||
        video.readyState < 2 ||
        isPausedRef.current ||
        isDecodingRef.current
      ) {
        return;
      }

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;

      isDecodingRef.current = true;
      frameCounterRef.current += 1;

      try {
        // 1. Hardware-accelerated native pass (Android Chrome / Edge)
        if (nativeDetectorRef.current) {
          try {
            const nativeResults = await nativeDetectorRef.current.detect(video);
            if (nativeResults?.length > 0 && nativeResults[0].rawValue) {
              emitBarcodeScan(nativeResults[0].rawValue, nativeResults[0].format);
              return;
            }
          } catch {
            // Fall through to ZXing WASM
          }
        }

        // 2. ZXing-C++ WASM pass (~140ms interval) with center ROI crop + wide fallback
        const now = performance.now();
        if (now - lastWasmRunRef.current < 140) return;
        lastWasmRunRef.current = now;

        const isWidePass = frameCounterRef.current % 4 === 0;
        let sx = 0;
        let sy = 0;
        let sw = vw;
        let sh = vh;

        if (!isWidePass) {
          const cropSize = Math.round(Math.min(vw, vh) * 0.78);
          sw = Math.min(vw, cropSize);
          sh = Math.min(vh, cropSize);
          sx = Math.round((vw - sw) / 2);
          sy = Math.round((vh - sh) / 2);
        }

        const maxDim = 760;
        const scale = Math.min(1, maxDim / Math.max(sw, sh));
        const cw = Math.max(160, Math.round(sw * scale));
        const ch = Math.max(160, Math.round(sh * scale));

        const canvas = canvasRef.current;
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
        }

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        ctx.filter = frameCounterRef.current % 3 === 0 ? 'contrast(1.22) brightness(1.03)' : 'none';
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
        ctx.filter = 'none';

        const imageData = ctx.getImageData(0, 0, cw, ch);
        const results = await readBarcodes(imageData, {
          formats: SUPPORTED_ZXING_FORMATS,
          tryHarder: true,
          tryRotate: true,
          tryInvert: true,
          tryDownscale: true,
          tryDenoise: true,
          binarizer: 'LocalAverage',
          maxNumberOfSymbols: 1,
        });

        if (results?.length > 0 && results[0].text) {
          emitBarcodeScan(results[0].text, results[0].format);
        }
      } catch (err) {
        if (frameCounterRef.current % 60 === 0) {
          addDebugLog(`Decode check: ${err?.message || err}`);
        }
      } finally {
        isDecodingRef.current = false;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [emitBarcodeScan, addDebugLog]);

  const stopCameraAndScanning = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    isDecodingRef.current = false;
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const configureTrackCapabilities = useCallback(
    async (stream) => {
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      const capabilities = track.getCapabilities ? track.getCapabilities() : {};
      const settings = track.getSettings ? track.getSettings() : {};

      if (settings.deviceId) setActiveCameraId(settings.deviceId);
      setTorchAvailable(Boolean(capabilities.torch));
      setTorchOn(false);

      if (capabilities.zoom && capabilities.zoom.max > capabilities.zoom.min) {
        setZoomRange({
          min: capabilities.zoom.min,
          max: Math.min(capabilities.zoom.max, 4),
          step: capabilities.zoom.step || 0.1,
        });
        setZoomValue(settings.zoom || capabilities.zoom.min || 1);
      } else {
        setZoomRange(null);
      }

      const advanced = [];
      if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes('continuous')) {
        advanced.push({ focusMode: 'continuous' });
      }
      if (Array.isArray(capabilities.exposureMode) && capabilities.exposureMode.includes('continuous')) {
        advanced.push({ exposureMode: 'continuous' });
      }
      if (advanced.length > 0 && track.applyConstraints) {
        try {
          await track.applyConstraints({ advanced });
        } catch {
          // Optional hardware constraint
        }
      }
    },
    []
  );

  const openStreamForDevice = useCallback(async (deviceId = '') => {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          facingMode: deviceId ? undefined : { ideal: 'environment' },
          width: { ideal: 1920, min: 640 },
          height: { ideal: 1080, min: 480 },
          frameRate: { ideal: 30 },
        },
      });
    } catch {
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' },
      });
    }
  }, []);

  const startCamera = useCallback(
    async (explicitDeviceId = '') => {
      try {
        setCameraError('');
        stopCameraAndScanning();

        const savedId = explicitDeviceId || localStorage.getItem(PREFERRED_CAMERA_STORAGE_KEY) || '';
        let stream;
        try {
          stream = await openStreamForDevice(savedId);
        } catch {
          if (savedId) {
            localStorage.removeItem(PREFERRED_CAMERA_STORAGE_KEY);
            stream = await openStreamForDevice('');
          } else {
            throw new Error('Could not open camera');
          }
        }

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = allDevices.filter((d) => d.kind === 'videoinput');
        setCameras(videoDevices);

        const currentDeviceId = stream.getVideoTracks()[0]?.getSettings?.().deviceId;
        if (!explicitDeviceId && !localStorage.getItem(PREFERRED_CAMERA_STORAGE_KEY) && videoDevices.length > 1) {
          const sortedRear = [...videoDevices]
            .map((d) => ({ device: d, score: scoreRearCamera(d.label) }))
            .sort((a, b) => b.score - a.score);
          const bestRear = sortedRear[0];
          if (bestRear && bestRear.score > 0 && bestRear.device.deviceId !== currentDeviceId) {
            stream.getTracks().forEach((t) => t.stop());
            stream = await openStreamForDevice(bestRear.device.deviceId);
            addDebugLog(`Selected main rear lens: ${bestRear.device.label || 'Rear'}`);
          }
        }

        activeStreamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch (playErr) {
            if (playErr.name !== 'AbortError') throw playErr;
          }
        }

        await configureTrackCapabilities(stream);
        startDecodingLoop();
      } catch (err) {
        addDebugLog(`Camera error: ${err.message}`);
        setCameraError(
          `Camera unavailable (${err.name || 'Error'}: ${err.message}). Allow camera permission and close other camera apps.`
        );
      }
    },
    [stopCameraAndScanning, openStreamForDevice, configureTrackCapabilities, startDecodingLoop, addDebugLog]
  );

  // Screen Wake Lock + auto-resume on visibility change
  const requestWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Optional
    }
  }, []);

  useEffect(() => {
    if (!token || !isSecure) return;
    requestWakeLock();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
        const track = activeStreamRef.current?.getVideoTracks?.()[0];
        if (!track || track.readyState === 'ended') {
          startCamera(activeCameraId);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      wakeLockRef.current?.release?.().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [token, isSecure, requestWakeLock, activeCameraId, startCamera]);

  useEffect(() => {
    if (!token || !isSecure) return;
    startCamera();
    return () => {
      stopCameraAndScanning();
      clearTimeout(pulseTimeoutRef.current);
    };
  }, [token, isSecure, startCamera, stopCameraAndScanning]);

  const handleViewfinderTap = async (e) => {
    getAudioContext();
    if (!videoRef.current || !activeStreamRef.current) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    setFocusRing({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    setTimeout(() => setFocusRing(null), 650);

    const track = activeStreamRef.current.getVideoTracks()[0];
    if (!track?.applyConstraints || !track.getCapabilities) return;

    const capabilities = track.getCapabilities();
    try {
      if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes('single-shot')) {
        await track.applyConstraints({
          advanced: [{ focusMode: 'single-shot', pointsOfInterest: [{ x: relX, y: relY }] }],
        });
        setTimeout(() => {
          if (capabilities.focusMode.includes('continuous')) {
            track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
          }
        }, 900);
      } else if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes('continuous')) {
        await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      }
    } catch {
      // Optional
    }
  };

  const toggleTorch = async () => {
    getAudioContext();
    if (!activeStreamRef.current || !torchAvailable) return;
    try {
      const track = activeStreamRef.current.getVideoTracks()[0];
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      addDebugLog('Flashlight toggle unsupported on this lens');
    }
  };

  const handleZoomChange = async (nextZoom) => {
    setZoomValue(nextZoom);
    const track = activeStreamRef.current?.getVideoTracks?.()[0];
    if (!track?.applyConstraints) return;
    try {
      await track.applyConstraints({ advanced: [{ zoom: Number(nextZoom) }] });
    } catch {
      // Optional
    }
  };

  const handleSwitchCamera = async () => {
    getAudioContext();
    if (cameras.length <= 1) return;
    const currentIdx = cameras.findIndex((c) => c.deviceId === activeCameraId);
    const nextIdx = (currentIdx + 1) % cameras.length;
    const nextCam = cameras[nextIdx];
    if (!nextCam?.deviceId) return;
    localStorage.setItem(PREFERRED_CAMERA_STORAGE_KEY, nextCam.deviceId);
    const label = nextCam.label || `Camera ${nextIdx + 1}`;
    setLensNotice(label);
    setTimeout(() => setLensNotice(''), 1800);
    await startCamera(nextCam.deviceId);
  };

  const handleDisconnect = () => {
    stopCameraAndScanning();
    clearInterval(heartbeatRef.current);
    if (connRef.current) {
      if (connRef.current.open) {
        try {
          connRef.current.send({ type: 'scanner:leave' });
        } catch {
          // Ignore
        }
      }
      try {
        connRef.current.close();
      } catch {
        // Ignore
      }
      connRef.current = null;
    }
    if (peerRef.current) {
      try {
        peerRef.current.destroy();
      } catch {
        // Ignore
      }
      peerRef.current = null;
    }
    if (socketRef.current) {
      socketRef.current.emit('scanner:leave');
      socketRef.current.disconnect();
    }
    navigate('/');
  };

  // Manual 6-digit pairing screen if opened without ?session=
  if (!token) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-zinc-950 p-6 text-zinc-100">
        <div className="w-full max-w-xs rounded-lg border border-zinc-800 bg-zinc-900 p-5 text-center space-y-4">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-md border border-zinc-700 bg-zinc-950 text-zinc-100">
            <LuScanBarcode className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight">Pair Mobile Scanner</h1>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Scan the QR code from InvoiceDesk on your desktop, or enter the 6-digit pairing code below.
            </p>
          </div>

          <form onSubmit={handleResolvePairCode} className="space-y-3">
            <input
              type="text"
              inputMode="numeric"
              maxLength={7}
              value={pairCodeInput}
              onChange={(e) => {
                setPairCodeInput(e.target.value);
                setPairError('');
              }}
              placeholder="000 000"
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-center font-mono text-lg font-semibold tracking-[0.2em] text-white placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none"
            />
            {pairError && <p className="text-xs text-rose-400">{pairError}</p>}
            <button
              type="submit"
              disabled={resolvingCode}
              className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {resolvingCode ? 'Connecting...' : 'Connect Scanner'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            Back to Billing
          </button>
        </div>
      </div>
    );
  }

  if (!isSecure) {
    const httpsUrl = `https://${window.location.host}${window.location.pathname}${window.location.search}`;
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-zinc-950 p-6 text-center text-zinc-100">
        <div className="w-full max-w-sm rounded-lg border border-zinc-800 bg-zinc-900 p-5 space-y-3">
          <LuCircleAlert className="mx-auto h-9 w-9 text-amber-500" />
          <h2 className="text-base font-semibold tracking-tight">HTTPS Required for Camera</h2>
          <p className="text-xs leading-relaxed text-zinc-400">
            Mobile browsers block camera access over plain <code className="text-amber-400">http://</code> Wi-Fi IPs.
            Open the HTTPS URL below, then tap <span className="text-zinc-200 font-medium">Advanced → Proceed</span> once if prompted.
          </p>
          <a
            href={httpsUrl}
            className="inline-flex w-full items-center justify-center rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            Open HTTPS Scanner
          </a>
          <p className="text-[11px] text-zinc-500">
            Desktop should be running the updated <code className="text-zinc-300">npm run dev</code> server (now HTTPS by default).
          </p>
        </div>
      </div>
    );
  }

  const activeCameraObj = cameras.find((c) => c.deviceId === activeCameraId);

  return (
    <div className="fixed inset-0 flex flex-col h-[100dvh] w-full bg-zinc-950 text-zinc-100 font-sans overflow-hidden overscroll-none select-none">
      {/* Header */}
      <header className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 px-3.5 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] shrink-0 touch-none">
        <div className="flex items-center gap-2 min-w-0">
          <LuCamera className="h-4 w-4 shrink-0 text-blue-400" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold tracking-tight leading-tight">
              InvoiceDesk Scanner
            </div>
            <div className="truncate text-[10px] text-zinc-400">
              {engineLabel}
              {activeCameraObj?.label ? ` · ${activeCameraObj.label}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {queuedCount > 0 && (
            <span className="rounded border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300 tabular-nums">
              {queuedCount} queued
            </span>
          )}
          {connectionStatus === 'connected' ? (
            desktopStatus === 'reconnecting' ? (
              <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-400">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                POS Syncing
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Paired
              </span>
            )
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-400">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-ping" />
              Reconnecting
            </span>
          )}
        </div>
      </header>

      {/* Session Error Banner */}
      {sessionError && (
        <div className="flex items-center justify-between gap-2 border-b border-rose-500/30 bg-rose-950/90 px-3.5 py-2 text-xs text-rose-200 shrink-0">
          <span>{sessionError}</span>
          <button
            type="button"
            onClick={handleDisconnect}
            className="shrink-0 rounded bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {/* Viewfinder */}
      <div
        className="relative flex-1 min-h-0 bg-black flex items-center justify-center overflow-hidden touch-none"
        onClick={handleViewfinderTap}
      >
        {cameraError ? (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-zinc-950/95 p-6 text-center">
            <LuCircleAlert className="h-9 w-9 text-rose-500 mb-3" />
            <h3 className="text-sm font-semibold mb-1">Camera Unavailable</h3>
            <p className="text-xs text-zinc-400 max-w-xs mb-4 leading-relaxed">{cameraError}</p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                startCamera(activeCameraId);
              }}
              className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 cursor-pointer"
            >
              Retry Camera
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!manualTestCode.trim()) return;
                emitBarcodeScan(manualTestCode.trim(), 'manual-test', { bypassCooldown: true });
                setManualTestCode('');
              }}
              onClick={(e) => e.stopPropagation()}
              className="mt-5 flex w-full max-w-xs gap-2"
            >
              <input
                type="text"
                value={manualTestCode}
                onChange={(e) => setManualTestCode(e.target.value)}
                placeholder="Type barcode (e.g. 10, 11)..."
                className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-white outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium hover:bg-zinc-700 cursor-pointer"
              >
                Send
              </button>
            </form>
          </div>
        ) : (
          <>
            <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />

            {lensNotice && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-md border border-zinc-700 bg-zinc-950/85 px-3 py-1 text-[11px] font-medium text-zinc-200">
                Lens: {lensNotice}
              </div>
            )}

            {focusRing && (
              <div
                className="pointer-events-none absolute z-20 -ml-7 -mt-7 h-14 w-14 rounded-full border-2 border-amber-400 animate-ping"
                style={{ left: focusRing.x, top: focusRing.y }}
              />
            )}

            {/* Reticle */}
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center px-6">
              <div
                className={`relative flex h-48 w-64 sm:h-52 sm:w-72 items-center justify-center rounded-lg border transition-colors duration-150 ${
                  scanSuccessPulse
                    ? 'border-emerald-400 bg-emerald-500/15'
                    : isPaused
                    ? 'border-amber-400/60 bg-black/45'
                    : 'border-white/25'
                }`}
              >
                {!isPaused && (
                  <div className="absolute left-4 right-4 h-0.5 bg-emerald-400/90 animate-pulse" />
                )}
                <div className="absolute top-0 left-0 h-5 w-5 rounded-tl-md border-t-3 border-l-3 border-emerald-400" />
                <div className="absolute top-0 right-0 h-5 w-5 rounded-tr-md border-t-3 border-r-3 border-emerald-400" />
                <div className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-md border-b-3 border-l-3 border-emerald-400" />
                <div className="absolute bottom-0 right-0 h-5 w-5 rounded-br-md border-b-3 border-r-3 border-emerald-400" />

                {isPaused && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      getAudioContext();
                      setIsPaused(false);
                    }}
                    className="pointer-events-auto inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 active:scale-[0.98] cursor-pointer"
                  >
                    <LuPlay className="h-3.5 w-3.5" />
                    Tap to Scan Next
                  </button>
                )}
              </div>
              <p className="mt-3 rounded bg-black/60 px-2.5 py-1 text-[11px] font-medium text-zinc-200">
                {isPaused
                  ? 'Paused — tap button to scan next item'
                  : 'Align barcode or QR code · Tap screen to focus'}
              </p>
            </div>

            {/* Hardware Zoom Slider */}
            {zoomRange && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-950/85 px-3 py-1.5"
              >
                <LuZoomIn className="h-3.5 w-3.5 text-zinc-300" />
                <input
                  type="range"
                  min={zoomRange.min}
                  max={zoomRange.max}
                  step={zoomRange.step}
                  value={zoomValue}
                  onChange={(e) => handleZoomChange(e.target.value)}
                  className="w-28 accent-blue-500 cursor-pointer"
                  aria-label="Camera zoom"
                />
                <span className="w-9 text-right font-mono text-[11px] text-zinc-200 tabular-nums">
                  {Number(zoomValue).toFixed(1)}x
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Control Panel */}
      <div className="shrink-0 space-y-2 border-t border-zinc-800 bg-zinc-900 px-3.5 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-h-[52dvh] overflow-y-auto overscroll-contain">
        {/* Last Scan + Live Bill Total */}
        <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3 flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                Last Scan
              </span>
              {scanCount > 0 && (
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-zinc-200">
                  {scanCount} items
                </span>
              )}
              {typeof liveCartTotal === 'number' && (
                <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-blue-300">
                  Bill {formatCurrency(liveCartTotal, liveCurrency)}
                </span>
              )}
            </div>

            {lastScanResult ? (
              <div className="mt-1">
                <div className="flex items-center gap-1.5 truncate text-sm font-semibold text-white">
                  {lastScanResult.status === 'error' ? (
                    <LuCircleAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  ) : (
                    <LuCircleCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                  <span className="truncate">
                    {lastScanResult.productName || lastScanResult.barcode}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                  {lastScanResult.message}
                </p>
              </div>
            ) : (
              <p className="mt-1 text-xs italic text-zinc-500">
                Point camera at a product barcode or QR code
              </p>
            )}
          </div>

          {lastScanResult?.barcode && lastScanResult.mode !== 'catalog' && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  emitBarcodeScan(lastScanResult.barcode, 'manual-undo', {
                    bypassCooldown: true,
                    action: 'decrement',
                  })
                }
                className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 active:scale-[0.96] cursor-pointer"
                title="Remove 1 unit"
                aria-label="Remove 1 unit"
              >
                <LuMinus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  emitBarcodeScan(lastScanResult.barcode, 'manual-repeat', {
                    bypassCooldown: true,
                    action: 'add',
                  })
                }
                className="flex h-8 items-center gap-0.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 active:scale-[0.96] cursor-pointer"
                title="Add 1 more unit"
                aria-label="Add 1 more unit"
              >
                <LuPlus className="h-3.5 w-3.5" />1
              </button>
            </div>
          )}
        </div>

        {/* Recent Scans Quick Repeat Strip */}
        {recentScans.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x pb-0.5">
            {recentScans.slice(1).map((item) => (
              <button
                key={`${item.barcode}-${item.ts}`}
                type="button"
                onClick={() =>
                  emitBarcodeScan(item.barcode, 'quick-repeat', {
                    bypassCooldown: true,
                    action: 'add',
                  })
                }
                className="shrink-0 inline-flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[10px] text-zinc-300 hover:border-zinc-600 cursor-pointer"
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    item.success ? 'bg-emerald-400' : 'bg-rose-400'
                  }`}
                />
                <span className="max-w-[96px] truncate">{item.label}</span>
                <span className="font-semibold text-emerald-400">+1</span>
              </button>
            ))}
          </div>
        )}

        {/* Controls Grid */}
        <div className="grid grid-cols-5 gap-1.5">
          <button
            type="button"
            onClick={() => {
              getAudioContext();
              const next = scanMode === 'auto' ? 'single' : 'auto';
              setScanMode(next);
              if (next === 'auto') setIsPaused(false);
            }}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-md border py-2 text-[10px] font-medium uppercase tracking-wider cursor-pointer transition-colors ${
              scanMode === 'single'
                ? 'border-blue-500/40 bg-blue-500/15 text-blue-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <span className="text-[11px] font-semibold">
              {scanMode === 'auto' ? 'Auto' : '1-by-1'}
            </span>
            <span>Mode</span>
          </button>

          <button
            type="button"
            onClick={() => {
              getAudioContext();
              setIsPaused((p) => !p);
            }}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-md border py-2 text-[10px] font-medium uppercase tracking-wider cursor-pointer transition-colors ${
              isPaused
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            {isPaused ? <LuPlay className="h-4 w-4" /> : <LuPause className="h-4 w-4" />}
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTorch}
            disabled={!torchAvailable}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-md border py-2 text-[10px] font-medium uppercase tracking-wider cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
              torchOn
                ? 'border-amber-500 bg-amber-400 text-zinc-950'
                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <LuFlashlight className="h-4 w-4" />
            <span>Flash</span>
          </button>

          <button
            type="button"
            onClick={handleSwitchCamera}
            disabled={cameras.length <= 1}
            className="flex flex-col items-center justify-center gap-0.5 rounded-md border border-zinc-800 bg-zinc-950 py-2 text-[10px] font-medium uppercase tracking-wider text-zinc-300 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <LuRefreshCw className="h-4 w-4" />
            <span>Lens</span>
          </button>

          <button
            type="button"
            onClick={handleDisconnect}
            className="flex flex-col items-center justify-center gap-0.5 rounded-md border border-rose-500/30 bg-rose-500/10 py-2 text-[10px] font-medium uppercase tracking-wider text-rose-300 hover:bg-rose-500/20 cursor-pointer transition-colors"
          >
            <LuPower className="h-4 w-4" />
            <span>Exit</span>
          </button>
        </div>

        {/* Collapsible Diagnostics + Manual Test Send */}
        <div className="rounded-md border border-zinc-800 bg-zinc-950 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400 hover:bg-zinc-900 cursor-pointer"
          >
            <span>Manual Test &amp; Logs ({debugLogs.length})</span>
            {showLogs ? <LuChevronDown className="h-3.5 w-3.5" /> : <LuChevronUp className="h-3.5 w-3.5" />}
          </button>
          {showLogs && (
            <div className="space-y-2 border-t border-zinc-800 px-3 py-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!manualTestCode.trim()) return;
                  emitBarcodeScan(manualTestCode.trim(), 'manual-test', { bypassCooldown: true });
                  setManualTestCode('');
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  value={manualTestCode}
                  onChange={(e) => setManualTestCode(e.target.value)}
                  placeholder="Type barcode (e.g. 10, 12)..."
                  className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-white outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-700 cursor-pointer"
                >
                  Send
                </button>
              </form>
              <div className="max-h-20 overflow-y-auto overscroll-contain touch-pan-y space-y-0.5 font-mono text-[10px] text-emerald-400 select-text">
                {debugLogs.length === 0 ? (
                  <span className="italic text-zinc-500">No events yet</span>
                ) : (
                  debugLogs.map((log, idx) => (
                    <div key={idx} className="break-all">
                      {log}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
