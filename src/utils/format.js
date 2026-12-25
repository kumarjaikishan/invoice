export function formatCurrency(amount, symbol = '₹') {
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(num));
  return `${num < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function formatSignedRoundOff(amount, symbol = '₹') {
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  if (Math.abs(num) < 0.005) return `${symbol}0.00`;
  const sign = num > 0 ? '+' : '-';
  return `${sign}${symbol}${Math.abs(num).toFixed(2)}`;
}

export function formatInvoiceNumber(prefix = 'INV', counter = 1) {
  const safePrefix = (prefix || 'INV').trim().toUpperCase();
  return `${safePrefix}-${String(counter).padStart(4, '0')}`;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function exportInvoiceCsv(invoice, currencySymbol = '₹') {
  const rows = [
    ['Invoice Number', invoice.invoiceNumber],
    ['Date', formatDateTime(invoice.createdAt)],
    ['Status', invoice.status],
    ['Payment Method', invoice.paymentMethod],
    ['Customer Name', invoice.customer?.name || 'Walk-in Customer'],
    ['Customer Phone', invoice.customer?.phone || ''],
    ['Customer GSTIN', invoice.customer?.gstin || ''],
    [],
    ['Barcode', 'Item', 'Qty', 'Unit Price', 'Discount %', 'Tax Rate %', 'Taxable', 'Tax', 'Line Total'],
    ...invoice.totals.lines.map((line) => [
      line.barcode,
      line.name,
      line.quantity,
      line.price.toFixed(2),
      line.discountPct.toFixed(2),
      line.taxRate.toFixed(2),
      line.taxableAmount.toFixed(2),
      line.taxAmount.toFixed(2),
      line.lineTotal.toFixed(2),
    ]),
    [],
    ['Gross Subtotal', `${currencySymbol}${invoice.totals.grossSubtotal.toFixed(2)}`],
    ['Line Discounts', `-${currencySymbol}${invoice.totals.totalLineDiscount.toFixed(2)}`],
    ['Invoice Discount', `-${currencySymbol}${invoice.totals.invoiceDiscountAmount.toFixed(2)}`],
    ['Taxable Value', `${currencySymbol}${invoice.totals.taxableAmount.toFixed(2)}`],
    ['Total Tax', `${currencySymbol}${invoice.totals.taxTotal.toFixed(2)}`],
    ['Round Off', formatSignedRoundOff(invoice.totals.roundOff, currencySymbol)],
    ['Grand Total', `${currencySymbol}${invoice.totals.grandTotal.toFixed(2)}`],
  ];

  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadTextFile(`${invoice.invoiceNumber}.csv`, csv, 'text/csv;charset=utf-8');
}

export function exportProductsCsv(products) {
  const header = ['barcode', 'name', 'category', 'unit', 'price', 'taxRate', 'stock'];
  const rows = [
    header,
    ...products.map((p) => [
      p.barcode,
      p.name,
      p.category,
      p.unit,
      p.price,
      p.taxRate,
      p.stock,
    ]),
  ];
  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadTextFile('invoicedesk-catalog.csv', csv, 'text/csv;charset=utf-8');
}

export function parseCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
}
