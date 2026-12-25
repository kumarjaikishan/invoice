import Peer from 'peerjs';

export const PEER_ID_PREFIX = 'invoicedesk-v1-';

export const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export function generatePairCode() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function normalizePairCode(raw = '') {
  return String(raw).replace(/\D/g, '').slice(0, 6);
}

export function toPeerId(codeOrToken = '') {
  const clean = String(codeOrToken).trim();
  if (clean.startsWith(PEER_ID_PREFIX)) return clean;
  return `${PEER_ID_PREFIX}${clean}`;
}

export function createPeer(peerId) {
  const options = {
    debug: 0,
    config: {
      iceServers: ICE_SERVERS,
    },
  };
  return peerId ? new Peer(peerId, options) : new Peer(options);
}

export function hasCustomRelayUrl() {
  const override = (import.meta.env.VITE_SCANNER_SERVER_URL || '').trim();
  return override.startsWith('http');
}

/**
 * Determine whether to use the Socket.IO relay server or serverless WebRTC P2P (PeerJS).
 * - If VITE_SCANNER_SERVER_URL is set -> always use 'relay'.
 * - If running in Vite dev server -> probe local Vite relay plugin, fallback to 'p2p'.
 * - On static hosts (Cloudflare Pages, Netlify, Vercel, etc.) -> use 'p2p' immediately
 *   so there are zero 404/405 console errors and pairing works out of the box.
 */
export async function detectDesktopTransport(serverUrl) {
  if (hasCustomRelayUrl()) {
    return { mode: 'relay' };
  }

  if (import.meta.env.DEV) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${serverUrl}/api/scanner/health`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const json = await res.json();
        if (json?.ok) {
          return { mode: 'relay', localIp: json.localIp || 'localhost' };
        }
      }
    } catch {
      // Fall through to P2P
    }
  }

  return { mode: 'p2p' };
}
