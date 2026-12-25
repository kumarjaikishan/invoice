import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LuCheck,
  LuCopy,
  LuDownload,
  LuEye,
  LuSearch,
  LuTrash2,
} from 'react-icons/lu';
import { useStore } from '../context/StoreContext';
import { INVOICE_STATUSES, PAYMENT_METHODS } from '../data/defaults';
import {
  exportInvoiceCsv,
  formatCurrency,
  formatDateTime,
} from '../utils/format';
import { ConfirmModal } from '../components/ConfirmModal';
import { ReceiptPrintModal } from '../components/ReceiptPrintModal';

const statusBadgeStyles = {
  Paid: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400',
  Pending: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400',
  Draft: 'bg-subtle text-muted',
};

export default function HistoryPage() {
  const navigate = useNavigate();
  const {
    invoices,
    settings,
    updateInvoiceStatus,
    deleteInvoice,
    loadInvoiceIntoDraft,
  } = useStore();
  const sym = settings.currencySymbol || '₹';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [methodFilter, setMethodFilter] = useState('All');
  const [viewing, setViewing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const metrics = useMemo(() => {
    const paid = invoices.filter((i) => i.status === 'Paid');
    const pending = invoices.filter((i) => i.status === 'Pending');
    const paidRevenue = paid.reduce((acc, i) => acc + (i.totals?.grandTotal || 0), 0);
    const pendingAmount = pending.reduce(
      (acc, i) => acc + (i.totals?.grandTotal || 0),
      0
    );
    const avgOrder = paid.length > 0 ? paidRevenue / paid.length : 0;
    return {
      paidRevenue,
      totalCount: invoices.length,
      avgOrder,
      pendingAmount,
      pendingCount: pending.length,
    };
  }, [invoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      const matchesStatus = statusFilter === 'All' || inv.status === statusFilter;
      const matchesMethod =
        methodFilter === 'All' || inv.paymentMethod === methodFilter;
      const matchesSearch =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        (inv.customer?.name || '').toLowerCase().includes(q) ||
        (inv.customer?.phone || '').toLowerCase().includes(q);
      return matchesStatus && matchesMethod && matchesSearch;
    });
  }, [invoices, search, statusFilter, methodFilter]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            Invoice History
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Review saved bills, reprint A4 or thermal receipts, track pending payments, or duplicate an invoice.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="rounded-md bg-accent px-3.5 py-1.5 text-xs font-medium text-white hover:bg-accent-hover active:scale-[0.98] transition-all cursor-pointer"
        >
          New Invoice
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Paid Revenue
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-foreground">
            {formatCurrency(metrics.paidRevenue, sym)}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Invoices Saved
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-foreground">
            {metrics.totalCount}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Avg. Paid Bill
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-foreground">
            {formatCurrency(metrics.avgOrder, sym)}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Pending ({metrics.pendingCount})
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-amber-600 dark:text-amber-400">
            {formatCurrency(metrics.pendingAmount, sym)}
          </div>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="rounded-lg border border-border bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-border bg-canvas p-0.5">
              {['All', ...INVOICE_STATUSES].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-surface text-foreground shadow-sm border border-border'
                      : 'text-muted hover:text-foreground border border-transparent'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              aria-label="Filter by payment method"
              className="rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:border-accent"
            >
              <option value="All">All Methods</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div className="relative w-full sm:w-64">
            <LuSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice # or customer..."
              className="w-full rounded-md border border-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        {invoices.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-foreground">No invoices saved yet</p>
            <p className="mt-1 text-xs text-muted">
              Complete a bill on the Billing screen and click Save to see it here.
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="mt-4 rounded-md border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-foreground hover:bg-subtle cursor-pointer"
            >
              Go to Billing
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-foreground">No matching invoices</p>
            <p className="mt-1 text-xs text-muted">
              Try changing your search query or status filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border bg-canvas text-left text-[11px] font-medium uppercase tracking-wider text-muted">
                  <th className="py-2.5 pl-4 pr-3">Invoice</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Payment</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filtered.map((inv) => (
                  <tr
                    key={inv.id}
                    className="hover:bg-subtle/40 transition-colors"
                  >
                    <td className="py-2.5 pl-4 pr-3 font-medium tabular-nums text-foreground">
                      {inv.invoiceNumber}
                      <span className="block text-[11px] font-normal text-muted">
                        {inv.totals?.itemCount || 0} units
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-muted whitespace-nowrap">
                      {formatDateTime(inv.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <div className="font-medium text-foreground">
                        {inv.customer?.name || 'Walk-in Customer'}
                      </div>
                      {inv.customer?.phone && (
                        <div className="text-muted tabular-nums">
                          {inv.customer.phone}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-muted">
                      {inv.paymentMethod}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-[11px] font-medium ${
                          statusBadgeStyles[inv.status] || statusBadgeStyles.Draft
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right text-sm font-medium tabular-nums text-foreground whitespace-nowrap">
                      {formatCurrency(inv.totals?.grandTotal || 0, inv.currencySymbol || sym)}
                    </td>
                    <td className="py-2.5 pl-2 pr-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {inv.status !== 'Paid' && (
                          <button
                            type="button"
                            onClick={() => updateInvoiceStatus(inv.id, 'Paid')}
                            className="rounded p-1.5 text-muted hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                            title="Mark as Paid"
                            aria-label={`Mark ${inv.invoiceNumber} as Paid`}
                          >
                            <LuCheck className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setViewing(inv)}
                          className="rounded p-1.5 text-muted hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
                          title="View & Print"
                          aria-label={`View ${inv.invoiceNumber}`}
                        >
                          <LuEye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportInvoiceCsv(inv, inv.currencySymbol || sym)
                          }
                          className="rounded p-1.5 text-muted hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
                          title="Export CSV"
                          aria-label={`Export ${inv.invoiceNumber} CSV`}
                        >
                          <LuDownload className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            loadInvoiceIntoDraft(inv);
                            navigate('/');
                          }}
                          className="rounded p-1.5 text-muted hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
                          title="Duplicate into Billing"
                          aria-label={`Duplicate ${inv.invoiceNumber}`}
                        >
                          <LuCopy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(inv)}
                          className="rounded p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors cursor-pointer"
                          title="Delete"
                          aria-label={`Delete ${inv.invoiceNumber}`}
                        >
                          <LuTrash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ReceiptPrintModal
        open={Boolean(viewing)}
        invoice={viewing}
        onClose={() => setViewing(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete invoice?"
        description={
          deleteTarget
            ? `Permanently delete ${deleteTarget.invoiceNumber} from history? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteInvoice(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
