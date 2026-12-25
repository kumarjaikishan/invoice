import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  LuCheck,
  LuCopy,
  LuExternalLink,
  LuSmartphone,
  LuX,
} from 'react-icons/lu';
import { useScanner } from './ScannerContext';
import { useStore } from '../../context/StoreContext';

export function ScannerModal() {
  const {
    showModal,
    setShowModal,
    activeSession,
    isMobileConnected,
    lastScannedItem,
    stopSession,
  } = useScanner();
  const { notify } = useStore();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!showModal) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setShowModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showModal, setShowModal]);

  if (!showModal || !activeSession) return null;

  const isLocalHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const sessionMode = activeSession.mode === 'relay' ? 'relay' : 'p2p';
  const hasLanIp =
    sessionMode === 'relay' && activeSession.localIp && activeSession.localIp !== 'localhost';

  let qrOrigin = window.location.origin;
  if (isLocalHost && hasLanIp) {
    const port = window.location.port ? `:${window.location.port}` : '';
    qrOrigin = `${window.location.protocol}//${activeSession.localIp}${port}`;
  }

  const modeQuery = `&mode=${sessionMode}`;
  const qrValue = `${qrOrigin}/mobile-scanner?session=${activeSession.scannerToken}${modeQuery}`;
  const localTestUrl = `${window.location.origin}/mobile-scanner?session=${activeSession.scannerToken}${modeQuery}`;
  const isHttpLan =
    qrOrigin.startsWith('http://') &&
    !qrOrigin.includes('localhost') &&
    !qrOrigin.includes('127.0.0.1');

  const formattedCode = activeSession.pairCode
    ? `${activeSession.pairCode.slice(0, 3)} ${activeSession.pairCode.slice(3)}`
    : '';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(qrValue);
      setCopied(true);
      notify('Pairing link copied.', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify('Could not copy pairing link.', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Connect Mobile Scanner"
      onClick={() => setShowModal(false)}
    >
      <div
        className="w-full max-w-sm rounded-lg border border-border bg-surface shadow-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-canvas text-foreground">
              <LuSmartphone className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                Connect Mobile Scanner
              </h2>
              <p className="text-xs text-muted">
                Stream barcodes &amp; QR codes straight to POS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowModal(false)}
            className="rounded-md p-1 text-muted hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
            aria-label="Close"
          >
            <LuX className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 flex flex-col items-center gap-4 text-center">
          {isHttpLan && (
            <div className="w-full rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-left text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
              <strong>HTTPS required for phone camera:</strong> Restart the server with{' '}
              <code className="font-mono font-semibold">npm run dev</code> (HTTPS is now enabled by default) and reopen this desktop page at{' '}
              <span className="font-mono underline">
                https://{window.location.host}
              </span>.
            </div>
          )}

          {!isHttpLan && qrOrigin.startsWith('https://') && hasLanIp && (
            <div className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-left text-[11px] leading-relaxed text-muted">
              On your phone, if you see a local certificate warning, tap{' '}
              <span className="font-medium text-foreground">Advanced → Proceed</span> once to allow camera access.
            </div>
          )}

          {/* QR Code */}
          <div className="rounded-lg border border-zinc-200 bg-white p-3.5 shadow-sm">
            <QRCodeSVG value={qrValue} size={188} level="M" includeMargin={false} />
          </div>

          {/* 6-digit Pairing Code */}
          {formattedCode && (
            <div className="w-full rounded-md border border-border bg-canvas px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                  Pairing Code
                </span>
                <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
                  {sessionMode === 'p2p' ? 'Direct P2P' : 'Local Relay'}
                </span>
              </div>
              <span className="font-mono text-base font-semibold tracking-widest text-foreground tabular-nums">
                {formattedCode}
              </span>
            </div>
          )}

          {/* Status Indicator */}
          {isMobileConnected ? (
            <div className="inline-flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              Phone connected and ready
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
              <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
              Waiting for phone to scan QR...
            </div>
          )}

          {lastScannedItem && (
            <div className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-left text-xs">
              <span className="text-[10px] font-medium uppercase tracking-wider text-muted">
                Last Received
              </span>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <span className="truncate font-mono font-medium text-foreground">
                  {lastScannedItem.barcode}
                </span>
                <span
                  className={
                    lastScannedItem.success
                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                      : 'text-rose-600 dark:text-rose-400 font-medium'
                  }
                >
                  {lastScannedItem.success ? 'Added' : 'Unmatched'}
                </span>
              </div>
            </div>
          )}

          {/* Copy link & local test button */}
          <div className="w-full space-y-2">
            <div className="flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 py-1.5">
              <input
                type="text"
                readOnly
                value={qrValue}
                onClick={(e) => e.target.select()}
                className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-muted outline-none truncate"
              />
              <button
                type="button"
                onClick={handleCopyUrl}
                className="shrink-0 inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] font-medium text-foreground hover:bg-subtle transition-colors cursor-pointer"
              >
                {copied ? (
                  <LuCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <LuCopy className="h-3 w-3" />
                )}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            {isLocalHost && (
              <button
                type="button"
                onClick={() => window.open(localTestUrl, '_blank', 'noopener,noreferrer')}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-subtle transition-colors cursor-pointer"
              >
                <LuExternalLink className="h-3.5 w-3.5 text-accent" />
                Open Test Scanner Tab (Localhost)
              </button>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-border bg-canvas px-5 py-3">
          <button
            type="button"
            onClick={stopSession}
            className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 active:scale-[0.98] transition-all cursor-pointer"
          >
            Disconnect
          </button>
          <button
            type="button"
            onClick={() => setShowModal(false)}
            className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-subtle transition-colors cursor-pointer"
          >
            Minimize
          </button>
        </div>
      </div>
    </div>
  );
}
