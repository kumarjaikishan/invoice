import { io } from 'socket.io-client';

/**
 * Resolve the Socket.IO server origin.
 * Uses optional VITE_SCANNER_SERVER_URL if deployed separately, otherwise same origin
 * (handled directly by the embedded Vite relay plugin in dev & preview).
 */
export const getScannerServerUrl = () => {
  const override = (import.meta.env.VITE_SCANNER_SERVER_URL || '').trim();
  if (override.startsWith('http')) {
    return override.replace(/\/+$/, '');
  }
  return window.location.origin;
};

export const createScannerSocket = () => {
  const url = getScannerServerUrl();
  return io(`${url}/scanner`, {
    path: '/api/socket.io',
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    timeout: 15000,
    transports: ['polling', 'websocket'],
  });
};
