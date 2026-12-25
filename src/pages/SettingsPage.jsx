import { useRef, useState } from 'react';
import { LuDownload, LuRotateCcw, LuUpload } from 'react-icons/lu';
import { useStore } from '../context/StoreContext';
import { downloadTextFile } from '../utils/format';
import { ConfirmModal } from '../components/ConfirmModal';

export default function SettingsPage() {
  const {
    settings,
    updateSettings,
    exportAllData,
    importAllData,
    resetAllData,
    notify,
  } = useStore();
  const [confirmReset, setConfirmReset] = useState(false);
  const fileRef = useRef(null);

  const handleBackupDownload = () => {
    const json = exportAllData();
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `invoicedesk-backup-${stamp}.json`,
      json,
      'application/json;charset=utf-8'
    );
    notify('Backup JSON downloaded.', 'success');
  };

  const handleRestore = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importAllData(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="border-b border-border pb-3.5">
        <h1 className="text-lg font-semibold tracking-tight text-foreground">
          Settings
        </h1>
        <p className="mt-0.5 text-xs text-muted">
          Configure your store header for printed invoices, default GST rules, and local backups.
        </p>
      </div>

      {/* Business Profile */}
      <section className="rounded-lg border border-border bg-surface p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Business Profile
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Shown at the top of A4 invoices and 80mm thermal receipts.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Business Name
            </label>
            <input
              type="text"
              value={settings.businessName}
              onChange={(e) => updateSettings({ businessName: e.target.value })}
              className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Tagline
            </label>
            <input
              type="text"
              value={settings.businessTagline}
              onChange={(e) => updateSettings({ businessTagline: e.target.value })}
              className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-muted mb-1">
              Address
            </label>
            <input
              type="text"
              value={settings.address}
              onChange={(e) => updateSettings({ address: e.target.value })}
              className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Phone
            </label>
            <input
              type="text"
              value={settings.phone}
              onChange={(e) => updateSettings({ phone: e.target.value })}
              className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              Email
            </label>
            <input
              type="email"
              value={settings.email}
              onChange={(e) => updateSettings({ email: e.target.value })}
              className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              GSTIN / Tax ID
            </label>
            <input
              type="text"
              value={settings.gstin}
              onChange={(e) =>
                updateSettings({ gstin: e.target.value.toUpperCase() })
              }
              className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm font-mono text-foreground focus:outline-none focus:border-accent"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Invoice Prefix
              </label>
              <input
                type="text"
                value={settings.invoicePrefix}
                onChange={(e) =>
                  updateSettings({ invoicePrefix: e.target.value.toUpperCase() })
                }
                maxLength={8}
                className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm font-mono text-foreground focus:outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Currency
              </label>
              <select
                value={settings.currencySymbol}
                onChange={(e) => updateSettings({ currencySymbol: e.target.value })}
                className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
              >
                <option value="₹">₹ (INR)</option>
                <option value="$">$ (USD)</option>
                <option value="€">€ (EUR)</option>
                <option value="£">£ (GBP)</option>
              </select>
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-muted mb-1">
              Default Receipt Footer Note
            </label>
            <textarea
              rows={2}
              value={settings.defaultFooterNote}
              onChange={(e) =>
                updateSettings({ defaultFooterNote: e.target.value })
              }
              className="w-full resize-none rounded-md border border-border bg-canvas px-3 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
            />
          </div>
        </div>
      </section>

      {/* Billing & Tax Preferences */}
      <section className="rounded-lg border border-border bg-surface p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Billing &amp; Tax Rules
          </h2>
          <p className="text-xs text-muted mt-0.5">
            Changes apply immediately to the active invoice draft.
          </p>
        </div>

        <div className="divide-y divide-border/70">
          <div className="flex items-center justify-between py-2.5">
            <div>
              <div className="text-sm font-medium text-foreground">Enable GST / Tax</div>
              <div className="text-xs text-muted">
                Calculate CGST and SGST slabs per product line item.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.taxEnabled}
              onChange={(e) => updateSettings({ taxEnabled: e.target.checked })}
              className="h-4 w-4 accent-accent cursor-pointer"
            />
          </div>

          {settings.taxEnabled && (
            <div className="flex items-center justify-between gap-4 py-2.5">
              <div>
                <div className="text-sm font-medium text-foreground">Tax Pricing Mode</div>
                <div className="text-xs text-muted">
                  Exclusive adds tax on top; Inclusive extracts tax from MRP.
                </div>
              </div>
              <div className="inline-flex rounded-md border border-border bg-canvas p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => updateSettings({ taxMode: 'exclusive' })}
                  className={`rounded px-3 py-1 text-xs font-medium cursor-pointer ${
                    settings.taxMode === 'exclusive'
                      ? 'bg-surface text-foreground shadow-sm border border-border'
                      : 'text-muted hover:text-foreground border border-transparent'
                  }`}
                >
                  Exclusive
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ taxMode: 'inclusive' })}
                  className={`rounded px-3 py-1 text-xs font-medium cursor-pointer ${
                    settings.taxMode === 'inclusive'
                      ? 'bg-surface text-foreground shadow-sm border border-border'
                      : 'text-muted hover:text-foreground border border-transparent'
                  }`}
                >
                  Inclusive
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between py-2.5">
            <div>
              <div className="text-sm font-medium text-foreground">Auto Round Off</div>
              <div className="text-xs text-muted">
                Round the grand total to the nearest whole number mathematically.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoRoundOff}
              onChange={(e) => updateSettings({ autoRoundOff: e.target.checked })}
              className="h-4 w-4 accent-accent cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between py-2.5">
            <div>
              <div className="text-sm font-medium text-foreground">Auto-Add on Barcode Match</div>
              <div className="text-xs text-muted">
                Automatically adds unambiguous exact barcode matches while scanning.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoScanEnabled}
              onChange={(e) => updateSettings({ autoScanEnabled: e.target.checked })}
              className="h-4 w-4 accent-accent cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between py-2.5">
            <div>
              <div className="text-sm font-medium text-foreground">Scanner Beep Sound</div>
              <div className="text-xs text-muted">
                Subtle confirmation tone generated locally with Web Audio API.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => updateSettings({ soundEnabled: e.target.checked })}
              className="h-4 w-4 accent-accent cursor-pointer"
            />
          </div>
        </div>
      </section>

      {/* Data Backup */}
      <section className="rounded-lg border border-border bg-surface p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Data &amp; Backup
          </h2>
          <p className="text-xs text-muted mt-0.5">
            All data is stored privately in your browser&apos;s local storage. Export backups regularly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleBackupDownload}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3.5 py-2 text-xs font-medium text-foreground hover:bg-subtle active:scale-[0.98] transition-all cursor-pointer"
          >
            <LuDownload className="h-3.5 w-3.5" />
            Export JSON Backup
          </button>

          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            onChange={handleRestore}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3.5 py-2 text-xs font-medium text-foreground hover:bg-subtle active:scale-[0.98] transition-all cursor-pointer"
          >
            <LuUpload className="h-3.5 w-3.5" />
            Restore Backup
          </button>

          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-surface px-3.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10 active:scale-[0.98] transition-all cursor-pointer sm:ml-auto"
          >
            <LuRotateCcw className="h-3.5 w-3.5" />
            Reset All Data
          </button>
        </div>
      </section>

      <ConfirmModal
        open={confirmReset}
        title="Reset all data?"
        description="This will erase all saved invoices, custom products, and settings, restoring the default starter catalog."
        confirmLabel="Reset Everything"
        destructive
        onConfirm={() => {
          resetAllData();
          setConfirmReset(false);
        }}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
