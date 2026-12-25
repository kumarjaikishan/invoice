import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_PRODUCTS,
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  createEmptyDraft,
} from '../data/defaults';
import { calculateInvoiceTotals } from '../utils/invoiceMath';
import { formatInvoiceNumber } from '../utils/format';

const StoreContext = createContext(null);

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function StoreProvider({ children }) {
  const [products, setProducts] = useState(() =>
    loadJson(STORAGE_KEYS.products, DEFAULT_PRODUCTS)
  );
  const [invoices, setInvoices] = useState(() =>
    loadJson(STORAGE_KEYS.invoices, [])
  );
  const [settings, setSettings] = useState(() => ({
    ...DEFAULT_SETTINGS,
    ...loadJson(STORAGE_KEYS.settings, {}),
  }));
  const [draft, setDraft] = useState(() => ({
    ...createEmptyDraft(),
    ...loadJson(STORAGE_KEYS.draft, {}),
  }));
  const [counter, setCounter] = useState(() => {
    const val = loadJson(STORAGE_KEYS.counter, 1);
    return Number.isInteger(val) && val > 0 ? val : 1;
  });

  const [toasts, setToasts] = useState([]);
  const toastIdRef = useRef(0);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message, tone = 'default') => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  // Persist to localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.products, JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.invoices, JSON.stringify(invoices));
  }, [invoices]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.draft, JSON.stringify(draft));
  }, [draft]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.counter, JSON.stringify(counter));
  }, [counter]);

  // Derived totals for the active draft invoice
  const draftTotals = useMemo(
    () =>
      calculateInvoiceTotals({
        items: draft.items,
        invoiceDiscountType: draft.invoiceDiscountType,
        invoiceDiscountValue: draft.invoiceDiscountValue,
        taxEnabled: settings.taxEnabled,
        taxMode: settings.taxMode,
        autoRoundOff: settings.autoRoundOff,
        amountTendered: draft.amountTendered,
      }),
    [draft, settings.taxEnabled, settings.taxMode, settings.autoRoundOff]
  );

  const nextInvoiceNumber = useMemo(
    () => formatInvoiceNumber(settings.invoicePrefix, counter),
    [settings.invoicePrefix, counter]
  );

  // Settings actions
  const updateSettings = useCallback((patch) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleTheme = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      theme: prev.theme === 'dark' ? 'light' : 'dark',
    }));
  }, []);

  // Product catalog CRUD
  const addProduct = useCallback(
    (product) => {
      const barcode = String(product.barcode || '').trim();
      const name = String(product.name || '').trim();
      if (!barcode || !name) {
        notify('Barcode and product name are required.', 'error');
        return false;
      }
      if (products.some((p) => p.barcode === barcode)) {
        notify(`Barcode "${barcode}" already exists.`, 'error');
        return false;
      }
      const clean = {
        barcode,
        name,
        category: product.category || 'Other',
        unit: product.unit || 'pcs',
        price: Math.max(0, Number(product.price) || 0),
        taxRate: Math.max(0, Math.min(100, Number(product.taxRate) || 0)),
        stock: Math.max(0, Math.floor(Number(product.stock) || 0)),
      };
      setProducts((prev) => [clean, ...prev]);
      notify(`Added "${clean.name}" to catalog.`, 'success');
      return true;
    },
    [products, notify]
  );

  const updateProduct = useCallback(
    (originalBarcode, updated) => {
      const nextBarcode = String(updated.barcode || '').trim();
      const name = String(updated.name || '').trim();
      if (!nextBarcode || !name) {
        notify('Barcode and product name are required.', 'error');
        return false;
      }
      if (
        nextBarcode !== originalBarcode &&
        products.some((p) => p.barcode === nextBarcode)
      ) {
        notify(`Barcode "${nextBarcode}" is already used by another item.`, 'error');
        return false;
      }
      setProducts((prev) =>
        prev.map((p) =>
          p.barcode === originalBarcode
            ? {
                barcode: nextBarcode,
                name,
                category: updated.category || 'Other',
                unit: updated.unit || 'pcs',
                price: Math.max(0, Number(updated.price) || 0),
                taxRate: Math.max(0, Math.min(100, Number(updated.taxRate) || 0)),
                stock: Math.max(0, Math.floor(Number(updated.stock) || 0)),
              }
            : p
        )
      );
      notify(`Updated "${name}".`, 'success');
      return true;
    },
    [products, notify]
  );

  const deleteProduct = useCallback(
    (barcode) => {
      setProducts((prev) => prev.filter((p) => p.barcode !== barcode));
      notify('Product removed from catalog.', 'default');
    },
    [notify]
  );

  const upsertImportedProducts = useCallback(
    (incoming) => {
      let added = 0;
      let updated = 0;
      setProducts((prev) => {
        const map = new Map(prev.map((p) => [p.barcode, p]));
        for (const item of incoming) {
          if (!item.barcode || !item.name) continue;
          if (map.has(item.barcode)) {
            updated += 1;
          } else {
            added += 1;
          }
          map.set(item.barcode, item);
        }
        return Array.from(map.values());
      });
      notify(`Imported catalog: ${added} added, ${updated} updated.`, 'success');
    },
    [notify]
  );

  // Draft cart actions
  const addItemToDraft = useCallback((product, qty = 1) => {
    const safeQty = Math.max(1, Number(qty) || 1);
    setDraft((prev) => {
      const existing = prev.items.find((i) => i.barcode === product.barcode);
      if (existing) {
        return {
          ...prev,
          items: prev.items.map((i) =>
            i.barcode === product.barcode
              ? { ...i, quantity: i.quantity + safeQty }
              : i
          ),
        };
      }
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            barcode: product.barcode,
            name: product.name,
            unit: product.unit || 'pcs',
            price: Math.max(0, Number(product.price) || 0),
            taxRate: Math.max(0, Number(product.taxRate) || 0),
            discountPct: Math.max(0, Number(product.discountPct) || 0),
            quantity: safeQty,
          },
        ],
      };
    });
  }, []);

  const updateDraftItem = useCallback((barcode, patch) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items
        .map((item) =>
          item.barcode === barcode ? { ...item, ...patch } : item
        )
        .filter((item) => item.quantity > 0),
    }));
  }, []);

  const removeDraftItem = useCallback((barcode) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.barcode !== barcode),
    }));
  }, []);

  const updateDraft = useCallback((patch) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateDraftCustomer = useCallback((patch) => {
    setDraft((prev) => ({
      ...prev,
      customer: { ...prev.customer, ...patch },
    }));
  }, []);

  const clearDraft = useCallback(() => {
    setDraft(createEmptyDraft());
  }, []);

  // Save current draft as a finalized invoice
  const finalizeInvoice = useCallback(
    (overrideStatus) => {
      if (draft.items.length === 0) {
        notify('Add at least one item before saving the invoice.', 'error');
        return null;
      }

      const status = overrideStatus || draft.status || 'Paid';
      const invoiceNumber = formatInvoiceNumber(settings.invoicePrefix, counter);
      const totalsSnapshot = calculateInvoiceTotals({
        items: draft.items,
        invoiceDiscountType: draft.invoiceDiscountType,
        invoiceDiscountValue: draft.invoiceDiscountValue,
        taxEnabled: settings.taxEnabled,
        taxMode: settings.taxMode,
        autoRoundOff: settings.autoRoundOff,
        amountTendered: draft.amountTendered,
      });

      const record = {
        id: `${invoiceNumber}-${Date.now()}`,
        invoiceNumber,
        createdAt: new Date().toISOString(),
        dueDate: draft.dueDate || '',
        status,
        paymentMethod: draft.paymentMethod,
        customer: {
          name: draft.customer.name.trim(),
          phone: draft.customer.phone.trim(),
          email: draft.customer.email.trim(),
          gstin: draft.customer.gstin.trim(),
        },
        notes: draft.notes.trim(),
        taxEnabled: settings.taxEnabled,
        taxMode: settings.taxMode,
        autoRoundOff: settings.autoRoundOff,
        invoiceDiscountType: draft.invoiceDiscountType,
        invoiceDiscountValue: Number(draft.invoiceDiscountValue) || 0,
        currencySymbol: settings.currencySymbol,
        businessSnapshot: {
          businessName: settings.businessName,
          businessTagline: settings.businessTagline,
          address: settings.address,
          phone: settings.phone,
          email: settings.email,
          gstin: settings.gstin,
          defaultFooterNote: settings.defaultFooterNote,
        },
        totals: totalsSnapshot,
      };

      setInvoices((prev) => [record, ...prev]);
      setCounter((prev) => prev + 1);

      // Deduct stock for finalized Paid/Pending invoices
      if (status !== 'Draft') {
        setProducts((prev) =>
          prev.map((prod) => {
            const sold = draft.items.find((i) => i.barcode === prod.barcode);
            if (!sold) return prod;
            return {
              ...prod,
              stock: Math.max(0, prod.stock - sold.quantity),
            };
          })
        );
      }

      setDraft(createEmptyDraft());
      notify(`Saved ${invoiceNumber} (${status}).`, 'success');
      return record;
    },
    [draft, settings, counter, notify]
  );

  // Invoice history actions
  const updateInvoiceStatus = useCallback(
    (id, status) => {
      setInvoices((prev) =>
        prev.map((inv) => (inv.id === id ? { ...inv, status } : inv))
      );
      notify(`Invoice marked as ${status}.`, 'success');
    },
    [notify]
  );

  const deleteInvoice = useCallback(
    (id) => {
      setInvoices((prev) => prev.filter((inv) => inv.id !== id));
      notify('Invoice deleted from history.', 'default');
    },
    [notify]
  );

  const loadInvoiceIntoDraft = useCallback(
    (invoice) => {
      setDraft({
        items: invoice.totals.lines.map((line) => ({
          barcode: line.barcode,
          name: line.name,
          unit: line.unit || 'pcs',
          price: line.price,
          taxRate: line.taxRate,
          discountPct: line.discountPct,
          quantity: line.quantity,
        })),
        customer: {
          name: invoice.customer?.name || '',
          phone: invoice.customer?.phone || '',
          email: invoice.customer?.email || '',
          gstin: invoice.customer?.gstin || '',
        },
        invoiceDiscountType: invoice.invoiceDiscountType || 'percent',
        invoiceDiscountValue: invoice.invoiceDiscountValue || 0,
        paymentMethod: invoice.paymentMethod || 'Cash',
        status: 'Paid',
        amountTendered: '',
        notes: invoice.notes || '',
        dueDate: '',
      });
      notify(`Loaded items from ${invoice.invoiceNumber} into Billing.`, 'success');
    },
    [notify]
  );

  // Backup / Restore / Reset
  const exportAllData = useCallback(() => {
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        products,
        invoices,
        settings,
        counter,
      },
      null,
      2
    );
  }, [products, invoices, settings, counter]);

  const importAllData = useCallback(
    (rawJson) => {
      try {
        const data = JSON.parse(rawJson);
        if (!data || typeof data !== 'object') {
          throw new Error('Invalid backup format');
        }
        if (Array.isArray(data.products)) setProducts(data.products);
        if (Array.isArray(data.invoices)) setInvoices(data.invoices);
        if (data.settings && typeof data.settings === 'object') {
          setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        }
        if (Number.isInteger(data.counter) && data.counter > 0) {
          setCounter(data.counter);
        }
        notify('Backup restored successfully.', 'success');
        return true;
      } catch {
        notify('Could not restore backup. Please check the JSON file.', 'error');
        return false;
      }
    },
    [notify]
  );

  const resetAllData = useCallback(() => {
    setProducts(DEFAULT_PRODUCTS);
    setInvoices([]);
    setSettings(DEFAULT_SETTINGS);
    setDraft(createEmptyDraft());
    setCounter(1);
    notify('All data reset to defaults.', 'default');
  }, [notify]);

  const value = useMemo(
    () => ({
      products,
      invoices,
      settings,
      draft,
      draftTotals,
      counter,
      nextInvoiceNumber,
      toasts,
      dismissToast,
      notify,
      updateSettings,
      toggleTheme,
      addProduct,
      updateProduct,
      deleteProduct,
      upsertImportedProducts,
      addItemToDraft,
      updateDraftItem,
      removeDraftItem,
      updateDraft,
      updateDraftCustomer,
      clearDraft,
      finalizeInvoice,
      updateInvoiceStatus,
      deleteInvoice,
      loadInvoiceIntoDraft,
      exportAllData,
      importAllData,
      resetAllData,
    }),
    [
      products,
      invoices,
      settings,
      draft,
      draftTotals,
      counter,
      nextInvoiceNumber,
      toasts,
      dismissToast,
      notify,
      updateSettings,
      toggleTheme,
      addProduct,
      updateProduct,
      deleteProduct,
      upsertImportedProducts,
      addItemToDraft,
      updateDraftItem,
      removeDraftItem,
      updateDraft,
      updateDraftCustomer,
      clearDraft,
      finalizeInvoice,
      updateInvoiceStatus,
      deleteInvoice,
      loadInvoiceIntoDraft,
      exportAllData,
      importAllData,
      resetAllData,
    ]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error('useStore must be used inside StoreProvider');
  }
  return ctx;
}
