/**
 * Pure, deterministic invoice calculation engine.
 * Fixes floating-point drift, NaN errors, and broken truncation rounding.
 */

const toNum = (val, fallback = 0) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

const round2 = (n) => Math.round((toNum(n) + Number.EPSILON) * 100) / 100;

export function calculateLineItem(item, { taxEnabled = true, taxMode = 'exclusive' } = {}) {
  const price = Math.max(0, toNum(item.price));
  const quantity = Math.max(0, toNum(item.quantity));
  const discountPct = Math.min(100, Math.max(0, toNum(item.discountPct)));
  const taxRate = taxEnabled ? Math.max(0, toNum(item.taxRate)) : 0;

  const gross = price * quantity;
  const lineDiscount = gross * (discountPct / 100);
  const netAfterDiscount = Math.max(0, gross - lineDiscount);

  let taxableAmount = 0;
  let taxAmount = 0;
  let lineTotal = 0;

  if (!taxEnabled || taxRate === 0) {
    taxableAmount = netAfterDiscount;
    taxAmount = 0;
    lineTotal = netAfterDiscount;
  } else if (taxMode === 'inclusive') {
    taxableAmount = netAfterDiscount / (1 + taxRate / 100);
    taxAmount = netAfterDiscount - taxableAmount;
    lineTotal = netAfterDiscount;
  } else {
    taxableAmount = netAfterDiscount;
    taxAmount = netAfterDiscount * (taxRate / 100);
    lineTotal = taxableAmount + taxAmount;
  }

  return {
    ...item,
    price,
    quantity,
    discountPct,
    taxRate,
    gross: round2(gross),
    lineDiscount: round2(lineDiscount),
    taxableAmount: round2(taxableAmount),
    taxAmount: round2(taxAmount),
    lineTotal: round2(lineTotal),
  };
}

export function calculateInvoiceTotals({
  items = [],
  invoiceDiscountType = 'percent',
  invoiceDiscountValue = 0,
  taxEnabled = true,
  taxMode = 'exclusive',
  autoRoundOff = true,
  amountTendered = '',
} = {}) {
  const lineResults = items.map((item) =>
    calculateLineItem(item, { taxEnabled, taxMode })
  );

  const itemCount = lineResults.reduce((acc, item) => acc + item.quantity, 0);
  const grossSubtotal = round2(
    lineResults.reduce((acc, item) => acc + item.gross, 0)
  );
  const totalLineDiscount = round2(
    lineResults.reduce((acc, item) => acc + item.lineDiscount, 0)
  );
  const rawTaxableSubtotal = round2(
    lineResults.reduce((acc, item) => acc + item.taxableAmount, 0)
  );
  const rawTaxTotal = round2(
    lineResults.reduce((acc, item) => acc + item.taxAmount, 0)
  );
  const preInvoiceDiscountTotal = round2(
    lineResults.reduce((acc, item) => acc + item.lineTotal, 0)
  );

  // Invoice-level discount applies proportionally so GST stays accurate
  const rawInvDiscVal = Math.max(0, toNum(invoiceDiscountValue));
  const invoiceDiscountAmount =
    invoiceDiscountType === 'percent'
      ? round2(rawTaxableSubtotal * (Math.min(100, rawInvDiscVal) / 100))
      : round2(Math.min(rawTaxableSubtotal, rawInvDiscVal));

  const discountRatio =
    rawTaxableSubtotal > 0
      ? Math.max(0, (rawTaxableSubtotal - invoiceDiscountAmount) / rawTaxableSubtotal)
      : 1;

  const taxableAmount = round2(rawTaxableSubtotal * discountRatio);
  const taxTotal = round2(rawTaxTotal * discountRatio);
  const cgst = round2(taxTotal / 2);
  const sgst = round2(taxTotal - cgst);

  // Build tax slab breakdown (e.g., 5%, 12%, 18%)
  const taxBreakdownMap = new Map();
  if (taxEnabled) {
    for (const line of lineResults) {
      if (line.taxRate <= 0) continue;
      const existing = taxBreakdownMap.get(line.taxRate) || {
        rate: line.taxRate,
        taxable: 0,
        tax: 0,
      };
      existing.taxable += line.taxableAmount * discountRatio;
      existing.tax += line.taxAmount * discountRatio;
      taxBreakdownMap.set(line.taxRate, existing);
    }
  }
  const taxBreakdown = Array.from(taxBreakdownMap.values())
    .sort((a, b) => a.rate - b.rate)
    .map((b) => ({
      rate: b.rate,
      taxable: round2(b.taxable),
      tax: round2(b.tax),
      cgst: round2(b.tax / 2),
      sgst: round2(b.tax - round2(b.tax / 2)),
    }));

  const exactTotal = round2(taxableAmount + taxTotal);
  const grandTotal = autoRoundOff ? Math.round(exactTotal) : exactTotal;
  const roundOff = round2(grandTotal - exactTotal);

  const hasTendered =
    amountTendered !== '' &&
    amountTendered !== null &&
    amountTendered !== undefined &&
    Number.isFinite(Number(amountTendered));
  const tendered = hasTendered ? Math.max(0, toNum(amountTendered)) : 0;
  const changeDue = hasTendered ? round2(tendered - grandTotal) : 0;

  return {
    lines: lineResults,
    itemCount,
    uniqueLines: lineResults.length,
    grossSubtotal,
    totalLineDiscount,
    preInvoiceDiscountTotal,
    invoiceDiscountAmount,
    taxableAmount,
    taxTotal,
    cgst,
    sgst,
    taxBreakdown,
    exactTotal,
    roundOff,
    grandTotal,
    hasTendered,
    tendered,
    changeDue,
  };
}
