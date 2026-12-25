import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LuDownload,
  LuPencil,
  LuPlus,
  LuSearch,
  LuShoppingCart,
  LuSmartphone,
  LuTrash2,
  LuUpload,
  LuX,
} from 'react-icons/lu';
import { useStore } from '../context/StoreContext';
import { useScanner } from '../modules/scanner/ScannerContext';
import { CATEGORIES } from '../data/defaults';
import { exportProductsCsv, formatCurrency, parseCsvLine } from '../utils/format';
import { ConfirmModal } from '../components/ConfirmModal';

const emptyForm = {
  barcode: '',
  name: '',
  category: 'Personal Care',
  unit: 'pcs',
  price: '',
  taxRate: '18',
  stock: '0',
};

export default function CatalogPage() {
  const navigate = useNavigate();
  const {
    products,
    settings,
    addProduct,
    updateProduct,
    deleteProduct,
    upsertImportedProducts,
    addItemToDraft,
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

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBarcode, setEditingBarcode] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const fileInputRef = useRef(null);
  const modalOpenRef = useRef(modalOpen);
  const productsRef = useRef(products);

  useEffect(() => {
    modalOpenRef.current = modalOpen;
  }, [modalOpen]);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  // Register live mobile scanner handler for Catalog:
  // fills barcode input when Add/Edit modal is open, or opens Add Product / filters catalog
  useEffect(() => {
    registerBarcodeHandler((data) => {
      const barcode = String(data?.barcode || '').trim();
      if (!barcode) return { success: false, message: 'Empty barcode', mode: 'catalog' };

      if (modalOpenRef.current) {
        setForm((prev) => ({ ...prev, barcode }));
        notify(`Barcode "${barcode}" filled into form.`, 'success');
        return {
          success: true,
          mode: 'catalog',
          productName: barcode,
          message: 'Filled into product barcode field',
        };
      }

      const existing = productsRef.current.find(
        (p) => p.barcode.toLowerCase() === barcode.toLowerCase()
      );
      if (existing) {
        setSearch(barcode);
        setCategoryFilter('All');
        notify(`Found "${existing.name}" in catalog.`, 'success');
        return {
          success: true,
          mode: 'catalog',
          productName: existing.name,
          message: `Found in catalog (${formatCurrency(existing.price, sym)})`,
        };
      }

      setEditingBarcode(null);
      setForm({ ...emptyForm, barcode });
      setModalOpen(true);
      notify(`New barcode "${barcode}" — enter product details.`, 'default');
      return {
        success: true,
        mode: 'catalog',
        productName: barcode,
        message: 'Opened Add Product form on desktop',
      };
    });

    return () => registerBarcodeHandler(null);
  }, [registerBarcodeHandler, notify, sym]);

  const stats = useMemo(() => {
    const totalValue = products.reduce(
      (acc, p) => acc + (Number(p.price) || 0) * (Number(p.stock) || 0),
      0
    );
    const lowStock = products.filter((p) => p.stock > 0 && p.stock <= 5).length;
    const outOfStock = products.filter((p) => p.stock <= 0).length;
    return {
      skus: products.length,
      totalValue,
      lowStock,
      outOfStock,
    };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat = categoryFilter === 'All' || p.category === categoryFilter;
      const matchesSearch =
        !q ||
        p.barcode.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [products, search, categoryFilter]);

  const openAdd = () => {
    setEditingBarcode(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (product) => {
    setEditingBarcode(product.barcode);
    setForm({
      barcode: product.barcode,
      name: product.name,
      category: product.category,
      unit: product.unit,
      price: String(product.price),
      taxRate: String(product.taxRate),
      stock: String(product.stock),
    });
    setModalOpen(true);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const ok = editingBarcode
      ? updateProduct(editingBarcode, form)
      : addProduct(form);
    if (ok) {
      setModalOpen(false);
    }
  };

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) {
        notify('CSV file must include a header row and at least one product.', 'error');
        return;
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const incoming = [];
      for (let i = 1; i < lines.length; i += 1) {
        const cols = parseCsvLine(lines[i]);
        const get = (name) => {
          const idx = headers.indexOf(name);
          return idx >= 0 ? cols[idx] : '';
        };
        const barcode = get('barcode');
        const name = get('name');
        if (!barcode || !name) continue;
        incoming.push({
          barcode,
          name,
          category: get('category') || 'Other',
          unit: get('unit') || 'pcs',
          price: Math.max(0, Number(get('price')) || 0),
          taxRate: Math.max(0, Math.min(100, Number(get('taxrate')) || 0)),
          stock: Math.max(0, Math.floor(Number(get('stock')) || 0)),
        });
      }
      if (incoming.length === 0) {
        notify('No valid product rows found in CSV.', 'error');
        return;
      }
      upsertImportedProducts(incoming);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3.5">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            Product Catalog
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Manage barcodes, prices, GST slabs, and stock levels for fast checkout.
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
            {isMobileConnected ? 'Phone Live' : 'Scan from Phone'}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-subtle active:scale-[0.98] transition-all cursor-pointer"
          >
            <LuUpload className="h-3.5 w-3.5" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={() => exportProductsCsv(products)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-subtle active:scale-[0.98] transition-all cursor-pointer"
          >
            <LuDownload className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover active:scale-[0.98] transition-all cursor-pointer"
          >
            <LuPlus className="h-3.5 w-3.5" />
            Add Product
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Total SKUs
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-foreground">
            {stats.skus}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Inventory Value
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-foreground">
            {formatCurrency(stats.totalValue, sym)}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Low Stock (≤5)
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-amber-600 dark:text-amber-400">
            {stats.lowStock}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Out of Stock
          </div>
          <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight text-rose-600 dark:text-rose-400">
            {stats.outOfStock}
          </div>
        </div>
      </div>

      {/* Filters + Table */}
      <div className="rounded-lg border border-border bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-4 py-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <LuSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search barcode, name, or category..."
              className="w-full rounded-md border border-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted focus:outline-none focus:border-accent"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:border-accent"
          >
            <option value="All">All Categories</option>
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-foreground">No products match</p>
            <p className="mt-1 text-xs text-muted">
              Try clearing your filter or add a new item to the catalog.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border bg-canvas text-left text-[11px] font-medium uppercase tracking-wider text-muted">
                  <th className="py-2.5 pl-4 pr-3">Barcode</th>
                  <th className="py-2.5 px-3">Product</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-right">Price</th>
                  <th className="py-2.5 px-3 text-right">GST</th>
                  <th className="py-2.5 px-3 text-right">Stock</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filtered.map((p) => (
                  <tr
                    key={p.barcode}
                    className="hover:bg-subtle/40 transition-colors"
                  >
                    <td className="py-2.5 pl-4 pr-3 font-mono text-xs text-muted tabular-nums">
                      {p.barcode}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-foreground">
                      {p.name}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-muted">
                      {p.category}
                    </td>
                    <td className="py-2.5 px-3 text-right text-xs font-medium tabular-nums text-foreground">
                      {formatCurrency(p.price, sym)}
                      <span className="text-muted font-normal">/{p.unit}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right text-xs tabular-nums text-muted">
                      {p.taxRate}%
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <span
                        className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                          p.stock <= 0
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400'
                            : p.stock <= 5
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400'
                            : 'bg-subtle text-foreground'
                        }`}
                      >
                        {p.stock} {p.unit}
                      </span>
                    </td>
                    <td className="py-2.5 pl-2 pr-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            addItemToDraft(p, 1);
                            notify(`Added "${p.name}" to current bill.`, 'success');
                            navigate('/');
                          }}
                          className="rounded p-1.5 text-muted hover:bg-accent/10 hover:text-accent transition-colors cursor-pointer"
                          title="Add to current bill"
                          aria-label={`Add ${p.name} to current bill`}
                        >
                          <LuShoppingCart className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="rounded p-1.5 text-muted hover:bg-subtle hover:text-foreground transition-colors cursor-pointer"
                          title="Edit product"
                          aria-label={`Edit ${p.name}`}
                        >
                          <LuPencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          className="rounded p-1.5 text-muted hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors cursor-pointer"
                          title="Delete product"
                          aria-label={`Delete ${p.name}`}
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

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-border bg-surface p-5 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                {editingBarcode ? 'Edit Product' : 'Add Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-muted hover:bg-subtle hover:text-foreground cursor-pointer"
                aria-label="Close"
              >
                <LuX className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Barcode *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.barcode}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, barcode: e.target.value }))
                    }
                    placeholder="e.g. 8901234567"
                    className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm font-mono text-foreground focus:outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Category
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, category: e.target.value }))
                    }
                    className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="e.g. Colgate Total 150g"
                  className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="col-span-1 sm:col-span-2">
                  <label className="block text-xs font-medium text-muted mb-1">
                    Unit Price ({sym}) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={form.price}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, price: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm tabular-nums text-foreground focus:outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Unit
                  </label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, unit: e.target.value }))
                    }
                    placeholder="pcs"
                    className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    GST %
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={form.taxRate}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, taxRate: e.target.value }))
                    }
                    className="w-full rounded-md border border-border bg-canvas px-2.5 py-1.5 text-sm tabular-nums text-foreground focus:outline-none focus:border-accent"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Stock Quantity
                </label>
                <input
                  type="number"
                  min="0"
                  value={form.stock}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, stock: e.target.value }))
                  }
                  className="w-full rounded-md border border-border bg-canvas px-3 py-1.5 text-sm tabular-nums text-foreground focus:outline-none focus:border-accent"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-md border border-border bg-surface px-3.5 py-2 text-xs font-medium text-foreground hover:bg-subtle cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-accent px-4 py-2 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
                >
                  {editingBarcode ? 'Save Changes' : 'Add Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete product?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.name}" (${deleteTarget.barcode}) from your catalog? Past invoices will not be affected.`
            : ''
        }
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteProduct(deleteTarget.barcode);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
