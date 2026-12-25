import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuChevronDown,
  LuChevronUp,
  LuMinus,
  LuPlus,
  LuPrinter,
  LuRotateCcw,
  LuSave,
  LuScanBarcode,
  LuSearch,
  LuSmartphone,
  LuTrash2,
  LuUser,
} from 'react-icons/lu';
import { useStore } from '../context/StoreContext';
import { useScanner } from '../modules/scanner/ScannerContext';
import { PAYMENT_METHODS } from '../data/defaults';
import { calculateInvoiceTotals } from '../utils/invoiceMath';
import { formatCurrency, formatSignedRoundOff } from '../utils/format';
import { playErrorBeep, playScanBeep } from '../utils/sound';
import { ConfirmModal } from '../components/ConfirmModal';
import { ReceiptPrintModal } from '../components/ReceiptPrintModal';

export default function BillingPage() {
  const {
    products,
    settings,
    draft,
    draftTotals,
    nextInvoiceNumber,
    updateSettings,
    addItemToDraft,
    updateDraftItem,
    removeDraftItem,
    updateDraft,
    updateDraftCustomer,
    clearDraft,
    finalizeInvoice,
    notify,
  } = useStore();
  const {
    isMobileConnected,
    activeSession,
    startSession,
    setShowModal: setShowScannerModal,
    registerBarcodeHandler,
  } = useScanner();

  const sym = settings.currencySymbol || '₹';
  const scanInputRef = useRef(null);
  const productsRef = useRef(products);
  const draftRef = useRef(draft);
  const settingsRef = useRef(settings);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Register live mobile scanner callback for Billing
  useEffect(() => {
    registerBarcodeHandler((data) => {
      const barcode = String(data?.barcode || '').trim();
      const action = data?.action === 'decrement' ? 'decrement' : 'add';
      const curSettings = settingsRef.current;
      const curDraft = draftRef.current;
      const curSym = curSettings.currencySymbol || '₹';

      const product = productsRef.current.find(
        (p) => p.barcode.toLowerCase() === barcode.toLowerCase()
      );
      if (!product) {
        playErrorBeep(curSettings.soundEnabled);
        notify(`Scanned barcode "${barcode}" not found in catalog.`, 'error');
        return {
          success: false,
          message: `Barcode "${barcode}" not found in catalog`,
          mode: 'billing',
          currencySymbol: curSym,
        };
      }

      const existing = curDraft.items.find((i) => i.barcode === product.barcode);
      let nextItems;
      let nextQty = 0;

      if (action === 'decrement') {
        if (!existing) {
          return {
            success: false,
            message: `${product.name} is not in the current bill`,
            productName: product.name,
            mode: 'billing',
            currencySymbol: curSym,
          };
        }
        nextQty = Math.max(0, existing.quantity - 1);
        updateDraftItem(product.barcode, { quantity: nextQty });
        nextItems = curDraft.items
          .map((i) => (i.barcode === product.barcode ? { ...i, quantity: nextQty } : i))
          .filter((i) => i.quantity > 0);
        playScanBeep(curSettings.soundEnabled);
        notify(`Removed 1 × ${product.name} via phone.`, 'default');
      } else {
        addItemToDraft(product, 1);
        nextQty = existing ? existing.quantity + 1 : 1;
        nextItems = existing
          ? curDraft.items.map((i) =>
              i.barcode === product.barcode ? { ...i, quantity: nextQty } : i
            )
          : [
              ...curDraft.items,
              {
                barcode: product.barcode,
                name: product.name,
                unit: product.unit || 'pcs',
                price: product.price,
                taxRate: product.taxRate,
                discountPct: 0,
                quantity: 1,
              },
            ];
        playScanBeep(curSettings.soundEnabled);
        notify(`Scanned ${product.name} (×${nextQty}) via phone.`, 'success');
      }

      const nextTotals = calculateInvoiceTotals({
        items: nextItems,
        invoiceDiscountType: curDraft.invoiceDiscountType,
        invoiceDiscountValue: curDraft.invoiceDiscountValue,
        taxEnabled: curSettings.taxEnabled,
        taxMode: curSettings.taxMode,
        autoRoundOff: curSettings.autoRoundOff,
        amountTendered: curDraft.amountTendered,
      });

      return {
        success: true,
        productName: product.name,
        price: product.price,
        qty: nextQty,
        cartTotal: nextTotals.grandTotal,
        itemCount: nextTotals.itemCount,
        currencySymbol: curSym,
        mode: 'billing',
        message:
          action === 'decrement'
            ? nextQty > 0
              ? `Updated qty: ${nextQty}`
              : 'Removed from bill'
            : `${formatCurrency(product.price, curSym)} · Qty: ${nextQty}`,
      };
    });

    return () => registerBarcodeHandler(null);
  }, [registerBarcodeHandler, addItemToDraft, updateDraftItem, notify]);

  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [scanError, setScanError] = useState('');
  const [customerOpen, setCustomerOpen] = useState(
    Boolean(draft.customer.name || draft.customer.phone || draft.customer.gstin)
  );
  const [customOpen, setCustomOpen] = useState(false);
  const [taxSlabsOpen, setTaxSlabsOpen] = useState(false);
  const [customItem, setCustomItem] = useState({
    name: '',
    price: '',
    taxRate: '18',
    quantity: '1',
  });
  const [confirmClear, setConfirmClear] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState(null);

  // Focus scanner on mount and with F2 or /
  useEffect(() => {
    scanInputRef.current?.focus();

    const handleGlobalKey = (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        scanInputRef.current?.focus();
        scanInputRef.current?.select();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        e.preventDefault();
        scanInputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.barcode.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [query, products]);

  const commitProduct = (product) => {
    addItemToDraft(product, 1);
    playScanBeep(settings.soundEnabled);
    setQuery('');
    setScanError('');
    setDropdownOpen(false);
    setActiveIndex(0);
    scanInputRef.current?.focus();
  };

  const handleScanChange = (e) => {
    const raw = e.target.value;
    setQuery(raw);
    setScanError('');
    setActiveIndex(0);

    const trimmed = raw.trim();
    if (!trimmed) {
      setDropdownOpen(false);
      return;
    }

    setDropdownOpen(true);

    // Safe auto-add: only trigger when barcode matches exactly AND no other barcode has this prefix
    if (settings.autoScanEnabled) {
      const exactMatch = products.find((p) => p.barcode === trimmed);
      if (exactMatch) {
        const hasLongerPrefixMatch = products.some(
          (p) => p.barcode !== trimmed && p.barcode.startsWith(trimmed)
        );
        if (!hasLongerPrefixMatch) {
          commitProduct(exactMatch);
        }
      }
    }
  };

  const handleScanKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setDropdownOpen(true);
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
      setQuery('');
      setScanError('');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = query.trim();
      if (!trimmed) return;

      const exact = products.find(
        (p) => p.barcode.toLowerCase() === trimmed.toLowerCase()
      );
      if (exact) {
        commitProduct(exact);
        return;
      }

      if (dropdownOpen && suggestions[activeIndex]) {
        commitProduct(suggestions[activeIndex]);
        return;
      }

      playErrorBeep(settings.soundEnabled);
      setScanError(`No product found matching "${trimmed}".`);
    }
  };

  const handleAddCustomItem = (e) => {
    e.preventDefault();
    const name = customItem.name.trim();
    const price = Number(customItem.price);
    const quantity = Math.max(1, Math.floor(Number(customItem.quantity) || 1));
    const taxRate = Math.max(0, Math.min(100, Number(customItem.taxRate) || 0));

    if (!name || !Number.isFinite(price) || price <= 0) {
      notify('Enter a valid item name and price.', 'error');
      return;
    }

    const customBarcode = `CUSTOM-${Date.now().toString().slice(-5)}`;
    addItemToDraft(
      { barcode: customBarcode, name, unit: 'pcs', price, taxRate, discountPct: 0 },
      quantity
    );
    playScanBeep(settings.soundEnabled);
    setCustomItem({ name: '', price: '', taxRate: '18', quantity: '1' });
    setCustomOpen(false);
    notify(`Added "${name}" to invoice.`, 'success');
    scanInputRef.current?.focus();
  };

  const handleSave = (overrideStatus, shouldOpenPrint = false) => {
    const record = finalizeInvoice(overrideStatus);
    if (record && shouldOpenPrint) {
      setPreviewInvoice(record);
    }
  };

  const handlePreviewDraft = () => {
    if (draft.items.length === 0) {
      notify('Add at least one item to preview the invoice.', 'error');
      return;
    }
    setPreviewInvoice({
      invoiceNumber: `${nextInvoiceNumber} (Preview)`,
      createdAt: new Date().toISOString(),
      dueDate: draft.dueDate,
      status: draft.status,
      paymentMethod: draft.paymentMethod,
      customer: draft.customer,
      notes: draft.notes,
      taxEnabled: settings.taxEnabled,
      taxMode: settings.taxMode,
      autoRoundOff: settings.autoRoundOff,
      invoiceDiscountType: draft.invoiceDiscountType,
      invoiceDiscountValue: draft.invoiceDiscountValue,
      currencySymbol: sym,
      businessSnapshot: {
        businessName: settings.businessName,
        businessTagline: settings.businessTagline,
        address: settings.address,
        phone: settings.phone,
        email: settings.email,
        gstin: settings.gstin,
        defaultFooterNote: settings.defaultFooterNote,
      },
      totals: draftTotals,
    });
  };

  const quickProducts = products.slice(0, 6);

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              New Invoice
            </h1>
            <span className="rounded border border-border bg-surface px-2 py-0.5 text-xs font-medium tabular-nums text-muted">
              {nextInvoiceNumber}
            </span>
            {settings.taxEnabled && (
              <span className="hidden sm:inline-flex rounded bg-subtle px-2 py-0.5 text-[11px] font-medium capitalize text-muted">
                GST {settings.taxMode}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Scan a barcode, search by name, or pick an item below to build the bill.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (activeSession ? setShowScannerModal(true) : startSession())}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] cursor-pointer ${
              isMobileConnected
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'border-border bg-surface text-foreground hover:bg-subtle'
            }`}
          >
            <LuSmartphone className="h-3.5 w-3.5" />
            {isMobileConnected ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Phone Connected
              </>
            ) : (
              'Connect Phone'
            )}
          </button>

          <label className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={settings.autoScanEnabled}
              onChange={(e) => updateSettings({ autoScanEnabled: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-border accent-accent"
            />
            Auto-scan
          </label>

          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            disabled={draft.items.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-subtle disabled:opacity-45 disabled:pointer-events-none active:scale-[0.98] transition-all cursor-pointer"
          >
            <LuRotateCcw className="h-3.5 w-3.5" />
            Clear
          </button>

          <button
            type="button"
            onClick={handlePreviewDraft}
            disabled={draft.items.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-subtle disabled:opacity-45 disabled:pointer-events-none active:scale-[0.98] transition-all cursor-pointer"
          >
            <LuPrinter className="h-3.5 w-3.5" />
            Preview
          </button>
        </div>
      </div>

      {/* Main Two-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Scanner + Line Items */}
        <div className="lg:col-span-8 space-y-4 min-w-0">
          {/* Scanner & Quick Add Card */}
          <div className="rounded-lg border border-border bg-surface p-4 space-y-3">
            <div className="relative">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <LuScanBarcode className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
                  <input
                    ref={scanInputRef}
                    type="text"
                    value={query}
                    onChange={handleScanChange}
                    onKeyDown={handleScanKeyDown}
                    onFocus={() => query.trim() && setDropdownOpen(true)}
                    onBlur={() => setTimeout(() => setDropdownOpen(false), 150)}
                    placeholder="Scan barcode or search product name (e.g. 10, shirt, rice)..."
                    aria-label="Scan barcode or search product"
                    className={`w-full rounded-md border bg-canvas py-2.5 pl-9 pr-3 text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent transition-colors ${
                      scanError ? 'border-rose-500' : 'border-border'
                    }`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setCustomOpen((v) => !v)}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2.5 text-xs font-medium text-foreground hover:bg-subtle active:scale-[0.98] transition-all cursor-pointer"
                >
                  <LuPlus className="h-3.5 w-3.5" />
                  Custom item
                </button>
              </div>

              {scanError && (
                <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">
                  {scanError}
                </p>
              )}

              {/* Autocomplete Dropdown */}
              {dropdownOpen && suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-md border border-border bg-surface shadow-md overflow-hidden">
                  <ul role="listbox" className="divide-y divide-border/60">
                    {suggestions.map((item, idx) => (
                      <li key={item.barcode}>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            commitProduct(item);
                          }}
                          className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                            idx === activeIndex
                              ? 'bg-subtle text-foreground'
                              : 'hover:bg-subtle/60 text-foreground'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{item.name}</div>
                            <div className="text-xs text-muted tabular-nums">
                              #{item.barcode} · {item.category} · Stock: {item.stock}
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <div className="font-medium text-foreground">
                              {formatCurrency(item.price, sym)}
                            </div>
                            {settings.taxEnabled && (
                              <div className="text-[11px] text-muted">
                                GST {item.taxRate}%
                              </div>
                            )}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Inline Custom Item Form */}
            {customOpen && (
              <form
                onSubmit={handleAddCustomItem}
                className="grid grid-cols-2 sm:grid-cols-12 gap-2 rounded-md border border-border bg-canvas p-3"
              >
                <input
                  type="text"
                  placeholder="Item description"
                  value={customItem.name}
                  onChange={(e) =>
                    setCustomItem((prev) => ({ ...prev, name: e.target.value }))
                  }
                  className="col-span-2 sm:col-span-5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                  required
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={`Price (${sym})`}
                  value={customItem.price}
                  onChange={(e) =>
                    setCustomItem((prev) => ({ ...prev, price: e.target.value }))
                  }
                  className="sm:col-span-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs tabular-nums text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                  required
                />
                <input
                  type="number"
                  min="1"
                  placeholder="Qty"
                  value={customItem.quantity}
                  onChange={(e) =>
                    setCustomItem((prev) => ({ ...prev, quantity: e.target.value }))
                  }
                  className="sm:col-span-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs tabular-nums text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                />
                <input
                  type="number"
                  min="0"
                  max="100"
                  placeholder="GST%"
                  value={customItem.taxRate}
                  onChange={(e) =>
                    setCustomItem((prev) => ({ ...prev, taxRate: e.target.value }))
                  }
                  className="sm:col-span-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs tabular-nums text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  className="col-span-2 sm:col-span-2 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-surface hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                >
                  Add line
                </button>
              </form>
            )}

            {/* Quick-pick bar */}
            {quickProducts.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted mr-1">
                  Quick add:
                </span>
                {quickProducts.map((p) => (
                  <button
                    key={p.barcode}
                    type="button"
                    onClick={() => commitProduct(p)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2 py-1 text-xs text-foreground hover:border-border-strong hover:bg-subtle active:scale-[0.98] transition-all cursor-pointer"
                    title={`Barcode ${p.barcode} — ${formatCurrency(p.price, sym)}`}
                  >
                    <span className="text-muted tabular-nums">{p.barcode}</span>
                    <span className="max-w-[130px] truncate">{p.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Line Items Table */}
          <div className="rounded-lg border border-border bg-surface overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <h2 className="text-xs font-medium uppercase tracking-wider text-muted">
                Line Items
              </h2>
              <span className="text-xs text-muted tabular-nums">
                {draftTotals.uniqueLines} {draftTotals.uniqueLines === 1 ? 'item' : 'items'} · {draftTotals.itemCount} {draftTotals.itemCount === 1 ? 'unit' : 'units'}
              </span>
            </div>

            {draftTotals.lines.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-canvas text-muted">
                  <LuSearch className="h-4 w-4" />
                </div>
                <p className="mt-3 text-sm font-medium text-foreground">
                  No items on this invoice yet
                </p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">
                  Start typing a barcode like <span className="font-medium text-foreground">10</span>, <span className="font-medium text-foreground">11</span>, <span className="font-medium text-foreground">12</span>, or search a product name above to add it instantly.
                </p>
                <button
                  type="button"
                  onClick={() => scanInputRef.current?.focus()}
                  className="mt-4 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-subtle transition-colors cursor-pointer"
                >
                  Focus scanner
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border bg-canvas text-left text-[11px] font-medium uppercase tracking-wider text-muted">
                      <th className="py-2.5 pl-4 pr-2">Item</th>
                      <th className="py-2.5 px-2 text-center">Qty</th>
                      <th className="py-2.5 px-2 text-right">Rate ({sym})</th>
                      <th className="py-2.5 px-2 text-right">Disc %</th>
                      {settings.taxEnabled && (
                        <th className="py-2.5 px-2 text-right">GST %</th>
                      )}
                      <th className="py-2.5 px-2 text-right">Amount</th>
                      <th className="py-2.5 pl-1 pr-3 text-right w-10">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {draftTotals.lines.map((line) => (
                      <tr
                        key={line.barcode}
                        className="hover:bg-subtle/40 transition-colors"
                      >
                        <td className="py-2.5 pl-4 pr-2 min-w-[160px]">
                          <div className="font-medium text-foreground text-sm leading-tight">
                            {line.name}
                          </div>
                          <div className="text-[11px] text-muted tabular-nums mt-0.5">
                            {line.barcode}
                          </div>
                        </td>

                        <td className="py-2.5 px-2">
                          <div className="mx-auto flex w-fit items-center rounded-md border border-border bg-canvas">
                            <button
                              type="button"
                              onClick={() =>
                                updateDraftItem(line.barcode, {
                                  quantity: line.quantity - 1,
                                })
                              }
                              className="p-1.5 text-muted hover:text-foreground hover:bg-subtle rounded-l-md transition-colors cursor-pointer"
                              aria-label={`Decrease quantity for ${line.name}`}
                            >
                              <LuMinus className="h-3 w-3" />
                            </button>
                            <input
                              type="number"
                              min="1"
                              value={line.quantity}
                              onChange={(e) => {
                                const val = Math.floor(Number(e.target.value));
                                if (Number.isFinite(val) && val > 0) {
                                  updateDraftItem(line.barcode, { quantity: val });
                                }
                              }}
                              aria-label={`Quantity for ${line.name}`}
                              className="w-10 bg-transparent text-center text-xs font-medium tabular-nums text-foreground focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateDraftItem(line.barcode, {
                                  quantity: line.quantity + 1,
                                })
                              }
                              className="p-1.5 text-muted hover:text-foreground hover:bg-subtle rounded-r-md transition-colors cursor-pointer"
                              aria-label={`Increase quantity for ${line.name}`}
                            >
                              <LuPlus className="h-3 w-3" />
                            </button>
                          </div>
                        </td>

                        <td className="py-2.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={line.price}
                            onChange={(e) =>
                              updateDraftItem(line.barcode, {
                                price: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            aria-label={`Unit price for ${line.name}`}
                            className="w-20 rounded border border-transparent bg-transparent px-1.5 py-1 text-right text-xs tabular-nums text-foreground hover:border-border focus:border-accent focus:bg-canvas focus:outline-none"
                          />
                        </td>

                        <td className="py-2.5 px-2 text-right">
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max="100"
                            value={line.discountPct}
                            onChange={(e) =>
                              updateDraftItem(line.barcode, {
                                discountPct: Math.min(
                                  100,
                                  Math.max(0, Number(e.target.value) || 0)
                                ),
                              })
                            }
                            aria-label={`Discount percent for ${line.name}`}
                            className="w-14 rounded border border-transparent bg-transparent px-1.5 py-1 text-right text-xs tabular-nums text-muted hover:border-border hover:text-foreground focus:border-accent focus:bg-canvas focus:text-foreground focus:outline-none"
                          />
                        </td>

                        {settings.taxEnabled && (
                          <td className="py-2.5 px-2 text-right text-xs tabular-nums text-muted">
                            {line.taxRate}%
                          </td>
                        )}

                        <td className="py-2.5 px-2 text-right text-sm font-medium tabular-nums text-foreground whitespace-nowrap">
                          {formatCurrency(line.lineTotal, sym)}
                        </td>

                        <td className="py-2.5 pl-1 pr-3 text-right">
                          <button
                            type="button"
                            onClick={() => removeDraftItem(line.barcode)}
                            className="rounded-md p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors cursor-pointer"
                            aria-label={`Remove ${line.name}`}
                          >
                            <LuTrash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right: Customer, Payment & Totals */}
        <div className="lg:col-span-4 space-y-4">
          {/* Customer Details Accordion */}
          <div className="rounded-lg border border-border bg-surface overflow-hidden">
            <button
              type="button"
              onClick={() => setCustomerOpen((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-subtle/50 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted">
                <LuUser className="h-3.5 w-3.5" />
                Customer
                {draft.customer.name && (
                  <span className="normal-case tracking-normal text-foreground font-medium truncate max-w-[140px]">
                    · {draft.customer.name}
                  </span>
                )}
              </span>
              {customerOpen ? (
                <LuChevronUp className="h-4 w-4 text-muted" />
              ) : (
                <LuChevronDown className="h-4 w-4 text-muted" />
              )}
            </button>

            {customerOpen && (
              <div className="border-t border-border p-4 space-y-2.5">
                <input
                  type="text"
                  placeholder="Customer name (optional)"
                  value={draft.customer.name}
                  onChange={(e) => updateDraftCustomer({ name: e.target.value })}
                  className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="tel"
                    placeholder="Phone"
                    value={draft.customer.phone}
                    onChange={(e) => updateDraftCustomer({ phone: e.target.value })}
                    className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    placeholder="GSTIN"
                    value={draft.customer.gstin}
                    onChange={(e) =>
                      updateDraftCustomer({ gstin: e.target.value.toUpperCase() })
                    }
                    className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                  />
                </div>
                <input
                  type="email"
                  placeholder="Email (optional)"
                  value={draft.customer.email}
                  onChange={(e) => updateDraftCustomer({ email: e.target.value })}
                  className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                />
              </div>
            )}
          </div>

          {/* Summary & Checkout Card */}
          <div className="rounded-lg border border-border bg-surface p-4 space-y-4">
            {/* Discount Control */}
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">
                Invoice Discount
              </label>
              <div className="flex gap-1.5">
                <div className="inline-flex rounded-md border border-border bg-canvas p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateDraft({ invoiceDiscountType: 'percent' })}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      draft.invoiceDiscountType === 'percent'
                        ? 'bg-surface text-foreground shadow-sm border border-border'
                        : 'text-muted hover:text-foreground border border-transparent'
                    }`}
                  >
                    %
                  </button>
                  <button
                    type="button"
                    onClick={() => updateDraft({ invoiceDiscountType: 'flat' })}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      draft.invoiceDiscountType === 'flat'
                        ? 'bg-surface text-foreground shadow-sm border border-border'
                        : 'text-muted hover:text-foreground border border-transparent'
                    }`}
                  >
                    {sym}
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={draft.invoiceDiscountValue || ''}
                  onChange={(e) =>
                    updateDraft({
                      invoiceDiscountValue: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  placeholder="0"
                  aria-label="Invoice discount value"
                  className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm tabular-nums text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
                />
              </div>
            </div>

            {/* Payment Method */}
            <div>
              <div className="text-xs font-medium text-muted mb-1.5">Payment Method</div>
              <div className="grid grid-cols-2 gap-1.5">
                {PAYMENT_METHODS.map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => updateDraft({ paymentMethod: method })}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      draft.paymentMethod === method
                        ? 'border-accent bg-accent/10 text-accent'
                        : 'border-border bg-canvas text-muted hover:text-foreground hover:bg-subtle'
                    }`}
                  >
                    {method}
                  </button>
                ))}
              </div>
            </div>

            {/* Cash Tendered Helper */}
            {draft.paymentMethod === 'Cash' && draftTotals.grandTotal > 0 && (
              <div className="rounded-md border border-border bg-canvas p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="cashTendered"
                    className="text-xs font-medium text-muted"
                  >
                    Cash Tendered
                  </label>
                  <input
                    id="cashTendered"
                    type="number"
                    min="0"
                    step="1"
                    value={draft.amountTendered}
                    onChange={(e) => updateDraft({ amountTendered: e.target.value })}
                    placeholder={String(draftTotals.grandTotal)}
                    className="w-28 rounded border border-border bg-surface px-2 py-1 text-right text-xs font-medium tabular-nums text-foreground focus:outline-none focus:border-accent"
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft({ amountTendered: String(draftTotals.grandTotal) })
                    }
                    className="rounded border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-subtle cursor-pointer"
                  >
                    Exact
                  </button>
                  {[100, 200, 500, 2000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => updateDraft({ amountTendered: String(amt) })}
                      className="rounded border border-border bg-surface px-2 py-0.5 text-[11px] tabular-nums text-muted hover:text-foreground hover:bg-subtle cursor-pointer"
                    >
                      {sym}{amt}
                    </button>
                  ))}
                </div>
                {draftTotals.hasTendered && (
                  <div className="flex items-center justify-between border-t border-border pt-2 text-xs font-medium tabular-nums">
                    <span className="text-muted">
                      {draftTotals.changeDue >= 0 ? 'Change Due' : 'Short By'}
                    </span>
                    <span
                      className={
                        draftTotals.changeDue >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {formatCurrency(Math.abs(draftTotals.changeDue), sym)}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Status & Notes */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Status
                </label>
                <select
                  value={draft.status}
                  onChange={(e) => updateDraft({ status: e.target.value })}
                  className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:border-accent"
                >
                  <option value="Paid">Paid</option>
                  <option value="Pending">Pending</option>
                  <option value="Draft">Draft</option>
                </select>
              </div>
              {draft.status === 'Pending' && (
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={draft.dueDate}
                    onChange={(e) => updateDraft({ dueDate: e.target.value })}
                    className="w-full rounded-md border border-border bg-canvas px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-accent"
                  />
                </div>
              )}
            </div>

            <textarea
              rows={2}
              value={draft.notes}
              onChange={(e) => updateDraft({ notes: e.target.value })}
              placeholder="Optional invoice note or reference..."
              className="w-full resize-none rounded-md border border-border bg-canvas px-3 py-1.5 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
            />

            {/* Totals Breakdown */}
            <div className="border-t border-border pt-3 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-muted">
                <span>Gross Subtotal</span>
                <span className="text-foreground">
                  {formatCurrency(draftTotals.grossSubtotal, sym)}
                </span>
              </div>

              {draftTotals.totalLineDiscount > 0 && (
                <div className="flex justify-between text-muted">
                  <span>Item Discounts</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    -{formatCurrency(draftTotals.totalLineDiscount, sym)}
                  </span>
                </div>
              )}

              {draftTotals.invoiceDiscountAmount > 0 && (
                <div className="flex justify-between text-muted">
                  <span>Invoice Discount</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    -{formatCurrency(draftTotals.invoiceDiscountAmount, sym)}
                  </span>
                </div>
              )}

              {settings.taxEnabled && (
                <>
                  <div className="flex justify-between text-muted">
                    <span>Taxable Value</span>
                    <span className="text-foreground">
                      {formatCurrency(draftTotals.taxableAmount, sym)}
                    </span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <button
                      type="button"
                      onClick={() => setTaxSlabsOpen((v) => !v)}
                      className="inline-flex items-center gap-1 hover:text-foreground cursor-pointer"
                    >
                      GST (CGST + SGST)
                      {draftTotals.taxBreakdown.length > 0 &&
                        (taxSlabsOpen ? (
                          <LuChevronUp className="h-3 w-3" />
                        ) : (
                          <LuChevronDown className="h-3 w-3" />
                        ))}
                    </button>
                    <span className="text-foreground">
                      {formatCurrency(draftTotals.taxTotal, sym)}
                    </span>
                  </div>

                  {taxSlabsOpen && draftTotals.taxBreakdown.length > 0 && (
                    <div className="rounded border border-border bg-canvas px-2.5 py-2 space-y-1 text-[11px] text-muted">
                      {draftTotals.taxBreakdown.map((b) => (
                        <div key={b.rate} className="flex justify-between">
                          <span>{b.rate}% slab</span>
                          <span>
                            CGST {formatCurrency(b.cgst, sym)} · SGST {formatCurrency(b.sgst, sym)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {settings.autoRoundOff && (
                <div className="flex justify-between text-muted">
                  <span>Round Off</span>
                  <span className="text-foreground">
                    {formatSignedRoundOff(draftTotals.roundOff, sym)}
                  </span>
                </div>
              )}

              <div className="flex items-baseline justify-between border-t border-border pt-2.5 mt-2">
                <span className="text-sm font-semibold text-foreground">Grand Total</span>
                <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                  {formatCurrency(draftTotals.grandTotal, sym)}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => handleSave(draft.status, true)}
                disabled={draft.items.length === 0}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-45 disabled:pointer-events-none active:scale-[0.98] transition-all cursor-pointer"
              >
                <LuPrinter className="h-4 w-4" />
                Save &amp; Print Invoice
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleSave(draft.status, false)}
                  disabled={draft.items.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-xs font-medium text-foreground hover:bg-subtle disabled:opacity-45 disabled:pointer-events-none active:scale-[0.98] transition-all cursor-pointer"
                >
                  <LuSave className="h-3.5 w-3.5" />
                  Save Only
                </button>
                <button
                  type="button"
                  onClick={() => handleSave('Draft', false)}
                  disabled={draft.items.length === 0}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-xs font-medium text-muted hover:text-foreground hover:bg-subtle disabled:opacity-45 disabled:pointer-events-none active:scale-[0.98] transition-all cursor-pointer"
                >
                  Save as Draft
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirmClear}
        title="Clear current invoice?"
        description="This will remove all line items, customer details, and discounts from the active draft."
        confirmLabel="Clear Invoice"
        destructive
        onConfirm={() => {
          clearDraft();
          setConfirmClear(false);
          scanInputRef.current?.focus();
        }}
        onCancel={() => setConfirmClear(false)}
      />

      <ReceiptPrintModal
        open={Boolean(previewInvoice)}
        invoice={previewInvoice}
        onClose={() => setPreviewInvoice(null)}
      />
    </div>
  );
}
