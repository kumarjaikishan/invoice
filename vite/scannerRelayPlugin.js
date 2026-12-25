import crypto from 'node:crypto';
import os from 'node:os';
import { Server } from 'socket.io';

const DEFAULT_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours sliding TTL
const DESKTOP_GRACE_MS = 45 * 1000; // 45s reconnect grace on desktop refresh

function getLocalIpAddress() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  const virtualPattern =
    /vethernet|wsl|hyper-v|virtualbox|vbox|vmware|docker|loopback|tailscale|zerotier|hamachi|bluetooth|pseudo|npcap/i;

  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family !== 'IPv4' || iface.internal) continue;

      let score = 0;
      if (virtualPattern.test(name)) score -= 100;
      if (/wi-?fi|wlan|wireless|ethernet|en0|eth0/i.test(name)) score += 30;
      if (iface.address.startsWith('192.168.')) score += 20;
      else if (iface.address.startsWith('10.')) score += 10;
      if (iface.address.startsWith('192.168.56.')) score -= 50;
      if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(iface.address)) score -= 20;

      candidates.push({ address: iface.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || 'localhost';
}

class ScannerSessionManager {
  constructor() {
    this.sessions = new Map();
    this.desktopTimers = new Map();
    this.cleanupTimer = setInterval(() => this.cleanupExpired(), 60_000);
    if (this.cleanupTimer.unref) this.cleanupTimer.unref();
  }

  generatePairCode() {
    for (let i = 0; i < 20; i += 1) {
      const code = String(crypto.randomInt(100000, 999999));
      const exists = Array.from(this.sessions.values()).some((s) => s.pairCode === code);
      if (!exists) return code;
    }
    return String(Date.now()).slice(-6);
  }

  createSession() {
    const sessionId = crypto.randomUUID();
    const scannerToken = crypto.randomUUID();
    const pairCode = this.generatePairCode();
    const now = Date.now();
    const session = {
      sessionId,
      scannerToken,
      pairCode,
      desktopSocketId: null,
      mobileSocketId: null,
      createdAt: now,
      lastActivityAt: now,
      expiresAt: now + DEFAULT_SESSION_TTL_MS,
    };
    this.sessions.set(sessionId, session);
    return session;
  }

  touch(sessionId) {
    const s = this.sessions.get(sessionId);
    if (!s) return null;
    const now = Date.now();
    s.lastActivityAt = now;
    s.expiresAt = now + DEFAULT_SESSION_TTL_MS;
    return s;
  }

  get(sessionId) {
    const s = this.sessions.get(sessionId);
    if (!s) return null;
    if (Date.now() > s.expiresAt) {
      this.delete(sessionId);
      return null;
    }
    return s;
  }

  getByTokenOrCode(token, pairCode) {
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    const cleanCode = typeof pairCode === 'string' ? pairCode.replace(/\D/g, '') : '';
    for (const s of this.sessions.values()) {
      if (
        (cleanToken && s.scannerToken === cleanToken) ||
        (cleanCode && cleanCode.length === 6 && s.pairCode === cleanCode)
      ) {
        if (Date.now() > s.expiresAt) {
          this.delete(s.sessionId);
          return null;
        }
        return s;
      }
    }
    return null;
  }

  registerDesktop(sessionId, socketId) {
    const s = this.get(sessionId);
    if (!s) return null;
    this.cancelDesktopTimer(sessionId);
    const previousDesktopSocketId =
      s.desktopSocketId && s.desktopSocketId !== socketId ? s.desktopSocketId : null;
    s.desktopSocketId = socketId;
    this.touch(sessionId);
    return { session: s, previousDesktopSocketId };
  }

  registerMobile(token, pairCode, socketId) {
    const s = this.getByTokenOrCode(token, pairCode);
    if (!s) return null;
    const previousMobileSocketId =
      s.mobileSocketId && s.mobileSocketId !== socketId ? s.mobileSocketId : null;
    s.mobileSocketId = socketId;
    this.touch(s.sessionId);
    return { session: s, previousMobileSocketId };
  }

  scheduleDesktopCleanup(sessionId, onExpire) {
    this.cancelDesktopTimer(sessionId);
    const timer = setTimeout(() => {
      this.desktopTimers.delete(sessionId);
      if (this.sessions.has(sessionId)) {
        onExpire?.();
        this.delete(sessionId);
      }
    }, DESKTOP_GRACE_MS);
    if (timer.unref) timer.unref();
    this.desktopTimers.set(sessionId, timer);
  }

  cancelDesktopTimer(sessionId) {
    const timer = this.desktopTimers.get(sessionId);
    if (timer) {
      clearTimeout(timer);
      this.desktopTimers.delete(sessionId);
    }
  }

  delete(sessionId) {
    this.cancelDesktopTimer(sessionId);
    return this.sessions.delete(sessionId);
  }

  cleanupExpired() {
    const now = Date.now();
    for (const [id, s] of this.sessions.entries()) {
      if (now > s.expiresAt) {
        this.delete(id);
      }
    }
  }

  destroy() {
    clearInterval(this.cleanupTimer);
    for (const timer of this.desktopTimers.values()) {
      clearTimeout(timer);
    }
    this.desktopTimers.clear();
  }
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 16_384) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function attachRelay(server) {
  if (!server?.httpServer || server.httpServer.__invoicedeskRelayAttached) return;
  server.httpServer.__invoicedeskRelayAttached = true;

  const manager = new ScannerSessionManager();

  // REST routes for creating & resolving pairing sessions
  server.middlewares.use(async (req, res, next) => {
    const urlPath = (req.url || '').split('?')[0];

    if (urlPath === '/api/scanner/session' && req.method === 'POST') {
      const session = manager.createSession();
      const localIp = getLocalIpAddress();
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          success: true,
          data: {
            sessionId: session.sessionId,
            scannerToken: session.scannerToken,
            pairCode: session.pairCode,
            expiresAt: new Date(session.expiresAt).toISOString(),
            localIp,
          },
        })
      );
      return;
    }

    if (urlPath === '/api/scanner/resolve' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const session = manager.getByTokenOrCode(body.token, body.pairCode);
      res.setHeader('Content-Type', 'application/json');
      if (!session) {
        res.statusCode = 404;
        res.end(
          JSON.stringify({
            success: false,
            message: 'Invalid or expired pairing code. Check the code on your desktop.',
          })
        );
        return;
      }
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          data: { scannerToken: session.scannerToken },
        })
      );
      return;
    }

    if (urlPath === '/api/scanner/health' && req.method === 'GET') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, localIp: getLocalIpAddress() }));
      return;
    }

    next();
  });

  // Attach Socket.IO relay on /api/socket.io
  const io = new Server(server.httpServer, {
    path: '/api/socket.io',
    transports: ['polling', 'websocket'],
    cors: {
      origin: true,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  const scannerNs = io.of('/scanner');

  scannerNs.on('connection', (socket) => {
    socket.on('scanner:create', ({ sessionId } = {}) => {
      const result = manager.registerDesktop(sessionId, socket.id);
      if (!result) {
        socket.emit('scanner:error', { message: 'Invalid or expired session ID' });
        return;
      }

      const { session, previousDesktopSocketId } = result;
      if (previousDesktopSocketId) {
        const prev = scannerNs.sockets.get(previousDesktopSocketId);
        if (prev) {
          prev.replacedByNewSocket = true;
          prev.disconnect(true);
        }
      }

      socket.sessionId = sessionId;
      socket.role = 'desktop';
      socket.join(sessionId);

      scannerNs.to(sessionId).emit('scanner:desktop_status', { status: 'online' });
      if (session.mobileSocketId) {
        socket.emit('scanner:connected');
      }
    });

    socket.on('joinSession', ({ token, pairCode } = {}) => {
      const result = manager.registerMobile(token, pairCode, socket.id);
      if (!result) {
        socket.emit('scanner:error', {
          message: 'Pairing session expired or invalid. Scan QR or enter the 6-digit code again.',
        });
        return;
      }

      const { session, previousMobileSocketId } = result;
      if (previousMobileSocketId) {
        const stale = scannerNs.sockets.get(previousMobileSocketId);
        if (stale) {
          stale.replacedByNewSocket = true;
          stale.disconnect(true);
        }
      }

      socket.sessionId = session.sessionId;
      socket.role = 'mobile';
      socket.join(session.sessionId);

      scannerNs.to(session.sessionId).emit('scanner:connected', {
        scannerToken: session.scannerToken,
      });
      socket.emit('scanner:desktop_status', {
        status: session.desktopSocketId ? 'online' : 'reconnecting',
      });
    });

    socket.on('barcodeDetected', (payload = {}, ack) => {
      const rawBarcode = typeof payload.barcode === 'string' ? payload.barcode.trim() : '';
      const scanId = typeof payload.scanId === 'string' ? payload.scanId : undefined;
      const action = payload.action === 'decrement' ? 'decrement' : 'add';
      const timestamp = Number(payload.timestamp) || Date.now();

      if (!rawBarcode || rawBarcode.length > 256) {
        if (typeof ack === 'function') ack({ ok: false, message: 'Invalid barcode payload' });
        return;
      }

      if (socket.role !== 'mobile' || !socket.sessionId) {
        if (typeof ack === 'function') ack({ ok: false, message: 'Unauthorized socket role' });
        return;
      }

      const session = manager.get(socket.sessionId);
      if (!session || session.mobileSocketId !== socket.id) {
        socket.emit('scanner:error', { message: 'Session expired or invalid' });
        if (typeof ack === 'function') ack({ ok: false, message: 'Session expired' });
        return;
      }

      manager.touch(socket.sessionId);

      if (!session.desktopSocketId) {
        if (typeof ack === 'function') {
          ack({ ok: false, message: 'Desktop POS is temporarily offline' });
        }
        socket.emit('scanner:result', {
          scanId,
          barcode: rawBarcode,
          success: false,
          message: 'Desktop POS is reconnecting...',
        });
        return;
      }

      scannerNs.to(socket.sessionId).emit('scanner:barcode', {
        scanId,
        barcode: rawBarcode,
        format: payload.format || undefined,
        action,
        timestamp,
      });

      if (typeof ack === 'function') {
        ack({ ok: true });
      }
    });

    socket.on('scanner:result', (data) => {
      if (socket.role !== 'desktop' || !socket.sessionId) return;
      manager.touch(socket.sessionId);
      scannerNs.to(socket.sessionId).emit('scanner:result', data);
    });

    socket.on('scanner:leave', () => {
      if (socket.sessionId && socket.role === 'mobile') {
        const s = manager.get(socket.sessionId);
        if (s && s.mobileSocketId === socket.id) {
          s.mobileSocketId = null;
          scannerNs.to(socket.sessionId).emit('scanner:disconnect', { reason: 'mobile_exit' });
        }
      }
    });

    socket.on('disconnect', () => {
      if (socket.replacedByNewSocket || !socket.sessionId) return;
      const s = manager.get(socket.sessionId);
      if (!s) return;

      if (socket.role === 'desktop' && s.desktopSocketId === socket.id) {
        s.desktopSocketId = null;
        scannerNs.to(socket.sessionId).emit('scanner:desktop_status', { status: 'reconnecting' });
        const sid = socket.sessionId;
        manager.scheduleDesktopCleanup(sid, () => {
          scannerNs.to(sid).emit('scanner:disconnect', { reason: 'desktop_closed' });
        });
      } else if (socket.role === 'mobile' && s.mobileSocketId === socket.id) {
        s.mobileSocketId = null;
        scannerNs.to(socket.sessionId).emit('scanner:disconnect', { reason: 'mobile_lost' });
      }
    });
  });

  server.httpServer.once('close', () => {
    manager.destroy();
    io.close();
  });
}

export function scannerRelayPlugin() {
  return {
    name: 'invoicedesk-scanner-relay',
    configureServer: attachRelay,
    configurePreviewServer: attachRelay,
  };
}
