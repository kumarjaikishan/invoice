export const STORAGE_KEYS = {
  products: 'invoicedesk_products_v1',
  invoices: 'invoicedesk_invoices_v1',
  settings: 'invoicedesk_settings_v1',
  draft: 'invoicedesk_draft_v1',
  counter: 'invoicedesk_counter_v1',
};

export const CATEGORIES = [
  'Personal Care',
  'Apparel',
  'Groceries',
  'Beverages',
  'Electronics',
  'Stationery',
  'Household',
  'Other',
];

export const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

export const INVOICE_STATUSES = ['Paid', 'Pending', 'Draft'];

export const DEFAULT_PRODUCTS = [
  {
    barcode: '10',
    name: 'Sensodyne Fresh Mint Toothpaste',
    category: 'Personal Care',
    unit: 'pcs',
    price: 50.36,
    taxRate: 18,
    stock: 42,
  },
  {
    barcode: '11',
    name: 'Patanjali Herbal Toothbrush',
    category: 'Personal Care',
    unit: 'pcs',
    price: 10.12,
    taxRate: 12,
    stock: 85,
  },
  {
    barcode: '12',
    name: 'Cotton Formal Shirt',
    category: 'Apparel',
    unit: 'pcs',
    price: 380.9,
    taxRate: 12,
    stock: 16,
  },
  {
    barcode: '13',
    name: 'Slim Fit Chino Trouser',
    category: 'Apparel',
    unit: 'pcs',
    price: 190.3,
    taxRate: 12,
    stock: 8,
  },
  {
    barcode: '8901030865279',
    name: 'Tata Gold Tea 500g',
    category: 'Beverages',
    unit: 'pack',
    price: 295.0,
    taxRate: 5,
    stock: 24,
  },
  {
    barcode: '8901491101837',
    name: 'Basmati Rice 1kg',
    category: 'Groceries',
    unit: 'kg',
    price: 145.5,
    taxRate: 5,
    stock: 4,
  },
  {
    barcode: '8901058852417',
    name: 'Ballpoint Pen Pack (10)',
    category: 'Stationery',
    unit: 'pack',
    price: 85.0,
    taxRate: 18,
    stock: 50,
  },
  {
    barcode: '8901725181222',
    name: 'USB-C Fast Charging Cable',
    category: 'Electronics',
    unit: 'pcs',
    price: 249.0,
    taxRate: 18,
    stock: 19,
  },
];

export const DEFAULT_SETTINGS = {
  businessName: 'Verma Retail & Essentials',
  businessTagline: 'General Merchandise & Daily Needs',
  address: '42 Market Road, Sector 14, New Delhi 110001',
  phone: '+91 98100 12345',
  email: 'billing@vermaretail.in',
  gstin: '07AABCV1234F1Z5',
  invoicePrefix: 'INV',
  currencySymbol: '₹',
  taxEnabled: true,
  taxMode: 'exclusive', // 'exclusive' | 'inclusive'
  autoRoundOff: true,
  autoScanEnabled: true,
  soundEnabled: true,
  theme: 'light', // 'light' | 'dark'
  defaultFooterNote: 'Thank you for your business. Goods once sold can be exchanged within 7 days with receipt.',
};

export const createEmptyDraft = () => ({
  items: [],
  customer: {
    name: '',
    phone: '',
    email: '',
    gstin: '',
  },
  invoiceDiscountType: 'percent', // 'percent' | 'flat'
  invoiceDiscountValue: 0,
  paymentMethod: 'Cash',
  status: 'Paid',
  amountTendered: '',
  notes: '',
  dueDate: '',
});
