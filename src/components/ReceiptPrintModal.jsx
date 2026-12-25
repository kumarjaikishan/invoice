import { useEffect, useState } from 'react';
import { LuDownload, LuPrinter, LuReceipt, LuFileText, LuX } from 'react-icons/lu';
import {
  exportInvoiceCsv,
  formatCurrency,
  formatDateTime,
  formatSignedRoundOff,
} from '../utils/format';

export function ReceiptPrintModal({ open, invoice, onClose }) {
  const [template, setTemplate] = useState('a4'); // 'a4' | 'thermal'

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !invoice) return null;

  const sym = invoice.currencySymbol || '₹';
  const biz = invoice.businessSnapshot || {};
  const { totals } = invoice;

  const handlePrint = () => {
    window.print();
  };

  const handleCsv = () => {
    exportInvoiceCsv(invoice, sym);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/50 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Invoice Print Preview"
      onClick={onClose}
    >
      <div
        className="mx-auto my-auto flex w-full max-w-4xl flex-col rounded-lg border border-border bg-surface shadow-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-canvas px-4 py-3 print:hidden">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-foreground">
              {invoice.invoiceNumber}
            </h3>
            <span className="rounded border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-muted">
              {invoice.status}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
              <button
                type="button"
                onClick={() => setTemplate('a4')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  template === 'a4'
                    ? 'bg-foreground text-surface'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <LuFileText className="h-3.5 w-3.5" />
                A4 Invoice
              </button>
              <button
                type="button"
                onClick={() => setTemplate('thermal')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  template === 'thermal'
                    ? 'bg-foreground text-surface'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <LuReceipt className="h-3.5 w-3.5" />
                80mm Thermal
              </button>
            </div>

            <button
              type="button"
              onClick={handleCsv}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-subtle active:scale-[0.98] transition-all cursor-pointer"
            >
              <LuDownload className="h-3.5 w-3.5" />
              CSV
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover active:scale-[0.98] transition-all cursor-pointer"
            >
              <LuPrinter className="h-3.5 w-3.5" />
              Print / PDF
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-foreground cursor-pointer"
              aria-label="Close preview"
            >
              <LuX className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Area */}
        <div className="max-h-[76vh] overflow-y-auto bg-subtle p-4 sm:p-8 print:max-h-none print:bg-white print:p-0">
          {template === 'a4' ? (
            <div
              id="print-area"
              className="mx-auto max-w-[210mm] rounded-md border border-border bg-white p-6 sm:p-8 text-zinc-900 shadow-sm"
            >
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-6 border-b border-zinc-200 pb-5">
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
                    {biz.businessName || 'InvoiceDesk'}
                  </h1>
                  {biz.businessTagline && (
                    <p className="text-xs text-zinc-500 mt-0.5">{biz.businessTagline}</p>
                  )}
                  <div className="mt-2.5 space-y-0.5 text-xs text-zinc-600">
                    {biz.address && <p>{biz.address}</p>}
                    <p>
                      {[biz.phone, biz.email].filter(Boolean).join(' · ')}
                    </p>
                    {biz.gstin && (
                      <p className="font-medium text-zinc-800">GSTIN: {biz.gstin}</p>
                    )}
                  </div>
                </div>

                <div className="text-left sm:text-right">
                  <div className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Tax Invoice
                  </div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-950">
                    {invoice.invoiceNumber}
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-xs text-zinc-600">
                    <p>Date: {formatDateTime(invoice.createdAt)}</p>
                    {invoice.dueDate && <p>Due: {invoice.dueDate}</p>}
                    <p>Payment: {invoice.paymentMethod}</p>
                    <p>
                      Status:{' '}
                      <span className="font-medium text-zinc-900">{invoice.status}</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Bill To */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-zinc-200 py-4 text-xs">
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    Bill To
                  </div>
                  <p className="mt-1 text-sm font-medium text-zinc-900">
                    {invoice.customer?.name || 'Walk-in Customer'}
                  </p>
                  {invoice.customer?.phone && (
                    <p className="text-zinc-600">{invoice.customer.phone}</p>
                  )}
                  {invoice.customer?.email && (
                    <p className="text-zinc-600">{invoice.customer.email}</p>
                  )}
                  {invoice.customer?.gstin && (
                    <p className="text-zinc-700 font-medium mt-0.5">
                      GSTIN: {invoice.customer.gstin}
                    </p>
                  )}
                </div>
                <div className="sm:text-right">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    Summary
                  </div>
                  <p className="mt-1 text-zinc-600">
                    {totals.uniqueLines} line items ({totals.itemCount} units)
                  </p>
                  {invoice.taxEnabled && (
                    <p className="text-zinc-600 capitalize">
                      Tax mode: {invoice.taxMode}
                    </p>
                  )}
                </div>
              </div>

              {/* Line Items Table */}
              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-300 text-left text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                      <th className="py-2 pr-2">#</th>
                      <th className="py-2 pr-3">Item &amp; Barcode</th>
                      <th className="py-2 px-2 text-right">Qty</th>
                      <th className="py-2 px-2 text-right">Rate</th>
                      <th className="py-2 px-2 text-right">Disc.</th>
                      {invoice.taxEnabled && (
                        <th className="py-2 px-2 text-right">GST</th>
                      )}
                      <th className="py-2 pl-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200">
                    {totals.lines.map((line, idx) => (
                      <tr key={line.barcode}>
                        <td className="py-2.5 pr-2 text-zinc-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-zinc-900">{line.name}</div>
                          <div className="text-[11px] text-zinc-500 tabular-nums">
                            {line.barcode}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-zinc-800">
                          {line.quantity} {line.unit || ''}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-zinc-800">
                          {formatCurrency(line.price, sym)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-zinc-600">
                          {line.discountPct > 0 ? `${line.discountPct}%` : '—'}
                        </td>
                        {invoice.taxEnabled && (
                          <td className="py-2.5 px-2 text-right tabular-nums text-zinc-600">
                            {line.taxRate}%
                          </td>
                        )}
                        <td className="py-2.5 pl-2 text-right font-medium tabular-nums text-zinc-900">
                          {formatCurrency(line.lineTotal, sym)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Tax breakdown + Totals */}
              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-6 border-t border-zinc-200 pt-4">
                <div>
                  {invoice.taxEnabled && totals.taxBreakdown?.length > 0 && (
                    <div>
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-1.5">
                        GST Breakdown
                      </div>
                      <table className="w-full text-[11px] border-collapse">
                        <thead>
                          <tr className="border-b border-zinc-200 text-zinc-500 text-right">
                            <th className="py-1 text-left font-medium">Slab</th>
                            <th className="py-1 font-medium">Taxable</th>
                            <th className="py-1 font-medium">CGST</th>
                            <th className="py-1 font-medium">SGST</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 tabular-nums text-zinc-700">
                          {totals.taxBreakdown.map((b) => (
                            <tr key={b.rate} className="text-right">
                              <td className="py-1 text-left">{b.rate}%</td>
                              <td className="py-1">{formatCurrency(b.taxable, sym)}</td>
                              <td className="py-1">{formatCurrency(b.cgst, sym)}</td>
                              <td className="py-1">{formatCurrency(b.sgst, sym)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {invoice.notes && (
                    <div className="mt-3 text-xs text-zinc-600">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                        Notes
                      </div>
                      <p className="mt-0.5 leading-relaxed">{invoice.notes}</p>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between text-zinc-600">
                    <span>Gross Subtotal</span>
                    <span>{formatCurrency(totals.grossSubtotal, sym)}</span>
                  </div>
                  {totals.totalLineDiscount > 0 && (
                    <div className="flex justify-between text-zinc-600">
                      <span>Item Discounts</span>
                      <span>-{formatCurrency(totals.totalLineDiscount, sym)}</span>
                    </div>
                  )}
                  {totals.invoiceDiscountAmount > 0 && (
                    <div className="flex justify-between text-zinc-600">
                      <span>
                        Invoice Discount{' '}
                        {invoice.invoiceDiscountType === 'percent'
                          ? `(${invoice.invoiceDiscountValue}%)`
                          : ''}
                      </span>
                      <span>-{formatCurrency(totals.invoiceDiscountAmount, sym)}</span>
                    </div>
                  )}
                  {invoice.taxEnabled && (
                    <>
                      <div className="flex justify-between text-zinc-600">
                        <span>Taxable Amount</span>
                        <span>{formatCurrency(totals.taxableAmount, sym)}</span>
                      </div>
                      <div className="flex justify-between text-zinc-600">
                        <span>CGST + SGST</span>
                        <span>{formatCurrency(totals.taxTotal, sym)}</span>
                      </div>
                    </>
                  )}
                  {invoice.autoRoundOff && (
                    <div className="flex justify-between text-zinc-600">
                      <span>Round Off</span>
                      <span>{formatSignedRoundOff(totals.roundOff, sym)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-zinc-300 pt-2 text-base font-semibold text-zinc-950">
                    <span>Grand Total</span>
                    <span>{formatCurrency(totals.grandTotal, sym)}</span>
                  </div>
                  {invoice.paymentMethod === 'Cash' && totals.hasTendered && (
                    <>
                      <div className="flex justify-between text-zinc-600 pt-1">
                        <span>Cash Tendered</span>
                        <span>{formatCurrency(totals.tendered, sym)}</span>
                      </div>
                      <div className="flex justify-between text-zinc-800 font-medium">
                        <span>Change Returned</span>
                        <span>{formatCurrency(Math.max(0, totals.changeDue), sym)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div className="mt-8 border-t border-zinc-200 pt-4 text-center text-[11px] text-zinc-500">
                {biz.defaultFooterNote || 'Thank you for your business.'}
              </div>
            </div>
          ) : (
            <div
              id="print-area"
              className="thermal-mode mx-auto w-full max-w-[80mm] rounded-md border border-border bg-white p-4 font-mono text-[11px] leading-snug text-zinc-900 shadow-sm"
            >
              <div className="text-center border-b border-dashed border-zinc-400 pb-2">
                <div className="text-sm font-bold">{biz.businessName || 'InvoiceDesk'}</div>
                {biz.address && <div className="mt-0.5 text-[10px]">{biz.address}</div>}
                {biz.phone && <div className="text-[10px]">Tel: {biz.phone}</div>}
                {biz.gstin && <div className="text-[10px] font-semibold">GSTIN: {biz.gstin}</div>}
              </div>

              <div className="border-b border-dashed border-zinc-400 py-2 text-[10px] space-y-0.5">
                <div className="flex justify-between">
                  <span>Bill: {invoice.invoiceNumber}</span>
                  <span>{invoice.paymentMethod}</span>
                </div>
                <div>Date: {formatDateTime(invoice.createdAt)}</div>
                <div>Cust: {invoice.customer?.name || 'Walk-in'}</div>
                {invoice.customer?.phone && <div>Ph: {invoice.customer.phone}</div>}
              </div>

              <div className="border-b border-dashed border-zinc-400 py-2">
                <div className="flex justify-between font-bold text-[10px] border-b border-zinc-300 pb-1 mb-1">
                  <span>ITEM</span>
                  <span>AMT</span>
                </div>
                <div className="space-y-1.5">
                  {totals.lines.map((line) => (
                    <div key={line.barcode}>
                      <div className="font-semibold">{line.name}</div>
                      <div className="flex justify-between text-[10px] tabular-nums">
                        <span>
                          {line.quantity} x {line.price.toFixed(2)}
                          {line.discountPct > 0 ? ` (-${line.discountPct}%)` : ''}
                        </span>
                        <span>{line.lineTotal.toFixed(2)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border-b border-dashed border-zinc-400 py-2 space-y-0.5 tabular-nums text-[10px]">
                <div className="flex justify-between">
                  <span>Items: {totals.itemCount}</span>
                  <span>Sub: {formatCurrency(totals.grossSubtotal, sym)}</span>
                </div>
                {totals.totalLineDiscount + totals.invoiceDiscountAmount > 0 && (
                  <div className="flex justify-between">
                    <span>Discount</span>
                    <span>
                      -{formatCurrency(totals.totalLineDiscount + totals.invoiceDiscountAmount, sym)}
                    </span>
                  </div>
                )}
                {invoice.taxEnabled && (
                  <div className="flex justify-between">
                    <span>Tax (CGST+SGST)</span>
                    <span>{formatCurrency(totals.taxTotal, sym)}</span>
                  </div>
                )}
                {invoice.autoRoundOff && (
                  <div className="flex justify-between">
                    <span>Round Off</span>
                    <span>{formatSignedRoundOff(totals.roundOff, sym)}</span>
                  </div>
                )}
                <div className="flex justify-between text-xs font-bold pt-1 border-t border-zinc-300">
                  <span>TOTAL</span>
                  <span>{formatCurrency(totals.grandTotal, sym)}</span>
                </div>
                {invoice.paymentMethod === 'Cash' && totals.hasTendered && (
                  <>
                    <div className="flex justify-between pt-0.5">
                      <span>Cash Recd</span>
                      <span>{formatCurrency(totals.tendered, sym)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Change</span>
                      <span>{formatCurrency(Math.max(0, totals.changeDue), sym)}</span>
                    </div>
                  </>
                )}
              </div>

              <div className="pt-2 text-center text-[10px]">
                {biz.defaultFooterNote || 'Thank you. Visit again!'}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
