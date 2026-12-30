import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { arrayMove } from '@dnd-kit/sortable';
import { Content as DialogSurface } from '@radix-ui/react-dialog';
import {
  ArrowDownToLine, ArrowLeft, ArrowUpFromLine, BookOpen, Calculator, FileText, FileUp, Lock, MoreHorizontal,
  Pause, Printer, Settings, ShoppingCart, Trash2, Unlock, X,
} from 'lucide-react';
import { formatCurrency } from '@/utils/helpers';
import { knowsCost, purchasePrice, sellsWithoutProfit } from '@/utils/productPrices';
import { toast as baseToast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle, DialogPortal, DialogOverlay } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { productsAPI, ordersAPI, customersAPI, posRegisterAPI, settingsAPI } from '@/services/api';
import { applyServerNotificationHint, openWhatsAppChat } from '@/services/notifications';
import { useBrand } from '@/context/BrandContext';
import { useAuth, getUserDisplayName } from '@/context/AuthContext';
import { usePosCartLayout } from '@/hooks/usePosCartLayout';
import { findProductByBarcode, productMatchesQuery } from '@/utils/productSearch';
import { productImageSrc, catalogFieldsForOrderLine } from '@/utils/productImage';
import { tracksInventory } from '@/utils/inventoryTrack';
import { mergePosSettings, mergeInventorySettings } from '@/utils/moduleSettings';
import { printPosSlip, printRegisterSlip } from '@/utils/posSlip';
import { posReceiptMessage } from '@/utils/whatsappMessages';
import { printStampedReceipt, receiptAcceptAttr, isReceiptUploadFile } from '@/utils/posStampedReceipt';
import { buildRegisterClosingStatement } from '@/utils/registerClosingStatement';
import { downloadFile } from '@/utils/documentFilename';
import { preparePaymentChime } from '@/utils/paymentSound';
import { isWalkIn, settleTender } from '@/utils/posSale';
import { readHeldSales, writeHeldSales } from '@/utils/heldSales';
import { slipMoney } from '@/utils/slipMoney';
import POSCatalog from './POSCatalog';
import { choiceImage, hasChoice, lineChoices } from '@/utils/productOptions';
import POSCart, { POSKeypad, lineKeyOf } from './POSCart';
import POSCustomer from './POSCustomer';
import POSCheckout from './POSCheckout';
import {
  CashMovementDialog, CloseRegisterDialog, HeldSalesDialog, NewCustomerDialog, OpenRegisterDialog, VariationDialog,
} from './POSDialogs';

const WALK_IN = { id: 'cust_walkin', name: 'Walk-in', phone: '' };
const LAST_SALE_KEY = 'amz_pos_last_sale';
const KEYPAD_KEY = 'amz_pos_keypad';
const EMPTY_REGISTER = { current: null, history: [], totals: {} };
const METHODS = ['Cash', 'Card', 'Bank Transfer'];

// Bottom left, clear of the cart and the pay button.
const at = { position: 'bottom-left' };
const toast = {
  success: (text) => baseToast.success(text, at),
  error: (text) => baseToast.error(text, at),
};
const messageOf = (err, fallback) => err?.response?.data?.message || err?.message || fallback;
const newId = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const emptyForm = (method = 'Cash') => ({
  paymentMethod: method, receivedAmount: '', discountType: 'amount', discountValue: '', taxPercent: '',
});

function availableStock(product, variationId = '') {
  const found = variationId && (product?.variations || []).find((v) => String(v.id) === String(variationId));
  const stock = found && found.stock != null && found.stock !== '' ? found.stock : product?.stock;
  return Number(stock ?? 0) || 0;
}

/** Ticks on its own, so the till is not redrawn every minute. */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);
  return <>{now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</>;
}

function billFor(cart, form) {
  const cents = (n) => Math.round(n * 100) / 100;
  const subtotal = cents(cart.reduce((sum, i) => sum + i.quantity * i.rate, 0));
  const raw = Math.max(0, Number(form.discountValue) || 0);
  const discount = Math.min(subtotal, form.discountType === 'percent' ? Math.round((subtotal * Math.min(100, raw)) / 100) : raw);
  const tax = Math.round(((subtotal - discount) * Math.min(100, Math.max(0, Number(form.taxPercent) || 0))) / 100);
  return { subtotal, discount, tax, payable: cents(subtotal - discount + tax) };
}

const POS = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { company } = useBrand();
  const cashier = getUserDisplayName(user) || 'Cashier';

  const [products, setProducts] = useState([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [customers, setCustomers] = useState([]);
  const [register, setRegister] = useState(EMPTY_REGISTER);
  const [registerReady, setRegisterReady] = useState(false);
  const [posCfg, setPosCfg] = useState(() => mergePosSettings({}));
  const [stockLimited, setStockLimited] = useState(true); // false when stock is not counted or may go below zero

  const [cart, setCart] = useState([]);
  const [customerId, setCustomerId] = useState(WALK_IN.id);
  const [form, setForm] = useState(emptyForm);
  const [adjusting, setAdjusting] = useState(false);
  const [search, setSearch] = useState('');
  const [activeKey, setActiveKey] = useState('');
  const [focus, setFocus] = useState({ key: '', at: 0 });
  const [keypad, setKeypad] = useState(() => localStorage.getItem(KEYPAD_KEY) === '1');
  const [dialog, setDialog] = useState(null); // { type, ...details }
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [stampBusy, setStampBusy] = useState(false);
  const [held, setHeld] = useState(readHeldSales);
  const [lastSale, setLastSale] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(LAST_SALE_KEY)); } catch { return null; }
  });
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [viewport, setViewport] = useState(null);

  const searchRef = useRef(null);
  const receivedRef = useRef(null);
  const customerRef = useRef(null);
  const stampInputRef = useRef(null);
  const cartButtonRef = useRef(null);
  const payingRef = useRef(false);
  const saleRef = useRef({ signature: '', id: '' });
  const cartRef = useRef(cart); // the latest cart, for scans that arrive faster than a redraw

  const registerOpen = !!register.current;
  const customer = useMemo(() => customers.find((c) => c.id === customerId)
    || customers.find((c) => isWalkIn(c)) || WALK_IN, [customers, customerId]);
  const bill = useMemo(() => billFor(cart, form), [cart, form]);
  const tender = settleTender({ payable: bill.payable, received: form.receivedAmount, method: form.paymentMethod, customer });
  const pieces = cart.reduce((sum, i) => sum + i.quantity, 0);
  const cartCounts = useMemo(() => {
    const counts = {};
    cart.forEach((i) => { counts[i.productId] = (counts[i.productId] || 0) + i.quantity; });
    return counts;
  }, [cart]);
  const defaultCategories = useMemo(() => ['all', ...[...new Set(products.map((p) => String(p.category || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b))], [products]);
  const layout = usePosCartLayout(user?.id, defaultCategories);

  const updateCart = (next) => {
    cartRef.current = next;
    setCart(next);
  };
  const patchForm = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const focusSearch = () => { if (!mobile) searchRef.current?.focus(); };

  const loadProducts = useCallback(async () => {
    try {
      const res = await productsAPI.getAll();
      setProducts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      toast.error(messageOf(err, 'Products did not load. Refresh the page.'));
    } finally {
      setProductsLoading(false);
    }
  }, []);
  const loadCustomers = useCallback(async () => {
    try {
      const res = await customersAPI.getAll();
      setCustomers(Array.isArray(res.data) ? res.data : []);
    } catch { /* walk-in sales still work */ }
  }, []);
  const loadRegister = useCallback(async () => {
    try {
      const res = await posRegisterAPI.get();
      setRegister(res.data || EMPTY_REGISTER);
      if (!res.data?.current) setDialog((open) => open || { type: 'open' });
    } catch (err) {
      toast.error(messageOf(err, 'Could not check the register. Refresh the page.'));
    } finally {
      setRegisterReady(true);
    }
  }, []);

  useEffect(() => { loadProducts(); loadCustomers(); loadRegister(); }, [loadProducts, loadCustomers, loadRegister]);
  useEffect(() => {
    settingsAPI.get().then((res) => {
      const cfg = mergePosSettings(res.data || {});
      setPosCfg(cfg);
      const { trackStock, allowNegativeStock } = mergeInventorySettings(res.data || {});
      setStockLimited(trackStock && !allowNegativeStock);
      if (METHODS.includes(cfg.defaultPayment)) patchForm({ paymentMethod: cfg.defaultPayment });
    }).catch(() => {});
  }, []);
  useEffect(() => {
    const breakpoint = window.matchMedia('(max-width: 1023px)');
    const update = () => { setMobile(breakpoint.matches); setSheetOpen(false); };
    breakpoint.addEventListener('change', update);
    return () => breakpoint.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    // Keep the pay button above the phone's keyboard.
    if (!mobile) return undefined;
    const visual = window.visualViewport;
    const resize = () => {
      const height = visual?.height ?? window.innerHeight;
      setViewport({ height, bottom: Math.max(0, window.innerHeight - height - (visual?.offsetTop ?? 0)) });
    };
    resize();
    visual?.addEventListener('resize', resize);
    visual?.addEventListener('scroll', resize);
    return () => {
      visual?.removeEventListener('resize', resize);
      visual?.removeEventListener('scroll', resize);
    };
  }, [mobile]);

  // ---------- Cart ----------
  const stockAllows = (item, quantity) => {
    const product = products.find((p) => p.id === item.productId);
    if (!product || !stockLimited || !tracksInventory(product)) return true;
    const stock = availableStock(product, item.variationId);
    if (quantity <= stock) return true;
    toast.error(stock > 0 ? `Only ${stock.toLocaleString('en-US')} of ${item.name} in stock.` : `${item.name} is out of stock. Book an order instead.`);
    return false;
  };

  /** False when the quantity was not accepted. */
  const setQuantity = (item, quantity) => {
    const key = lineKeyOf(item);
    const current = cartRef.current.find((c) => lineKeyOf(c) === key);
    if (!current || !Number.isSafeInteger(quantity)) return false;
    if (quantity > current.quantity && !stockAllows(item, quantity)) return false;
    updateCart(quantity > 0
      ? cartRef.current.map((c) => (lineKeyOf(c) === key ? { ...c, quantity } : c))
      : cartRef.current.filter((c) => lineKeyOf(c) !== key));
    return true;
  };

  const addProduct = (product, choiceIds = null, { scanned = false } = {}) => {
    if (!registerOpen) {
      if (registerReady) setDialog({ type: 'open' });
      return;
    }
    if (!choiceIds && hasChoice(product)) {
      setDialog({ type: 'variation', product, scanned });
      return;
    }
    const fields = catalogFieldsForOrderLine(product, null, choiceIds);
    const line = {
      productId: product.id,
      variationId: fields.variationId,
      variationName: fields.variationName,
      options: fields.options,
      productType: product.productType,
      trackInventory: tracksInventory(product),
      name: fields.name,
      rate: Number(fields.rate || product.effectivePrice || 0),
      size: fields.size || product.size || '',
      material: fields.material || product.material || '',
      sku: fields.sku,
      image: choiceImage(product, lineChoices(fields)) || productImageSrc(product),
    };
    const key = lineKeyOf(line);
    const existing = cartRef.current.find((c) => lineKeyOf(c) === key);
    if (existing ? !setQuantity(existing, existing.quantity + 1) : !stockAllows(line, 1)) return;
    if (!existing) {
      updateCart([...cartRef.current, { ...line, quantity: 1 }]);
      if (sellsWithoutProfit(product, line.rate)) toast.error(`${line.name} was bought at ${formatCurrency(purchasePrice(product))}. This price gives no profit.`);
      if (!knowsCost(product)) {
        productsAPI.checkPrice(product.id, line.rate)
          .then(({ data }) => { if (data.tooLow) toast.error(`${line.name}: this price is too low. Ask an admin before you sell it.`); })
          .catch(() => {});
      }
    }
    setActiveKey(key);
    // After a scan the cursor stays in the search box for the next scan.
    if (!mobile && !scanned && !keypad) setFocus({ key, at: Date.now() });
  };
  const addProductRef = useRef(addProduct);
  addProductRef.current = addProduct;
  const pickProduct = useCallback((product) => addProductRef.current(product), []);
  const bookOrder = useCallback(() => navigate('/orders/new'), [navigate]);

  const scan = (code) => {
    if (posCfg.barcodeScan === false) return false;
    const hit = findProductByBarcode(products, code);
    if (!hit) return false;
    // A sticker names one choice. When the product asks for more, the window opens with it chosen.
    const groups = hit.product.optionGroups || [];
    if (hit.variation && groups.length > 1) {
      if (registerOpen) setDialog({ type: 'variation', product: hit.product, scanned: true, chosen: lineChoices(catalogFieldsForOrderLine(hit.product, hit.variation)) });
      else addProduct(hit.product);
    } else addProduct(hit.product, hit.variation ? [hit.variation.id] : null, { scanned: true });
    setSearch('');
    return true;
  };
  const submitSearch = (text) => {
    if (scan(text)) return;
    const found = products.filter((p) => productMatchesQuery(p, text));
    if (found.length === 1) {
      setSearch('');
      addProduct(found[0]);
    } else if (!found.length) {
      toast.error(`Nothing found for “${text}”.`);
      searchRef.current?.select();
    }
  };

  const resetSale = () => {
    updateCart([]);
    setCustomerId(WALK_IN.id);
    setForm(emptyForm(METHODS.includes(posCfg.defaultPayment) ? posCfg.defaultPayment : 'Cash'));
    setAdjusting(false);
    setActiveKey('');
    setSearch('');
  };

  // ---------- Hold and resume ----------
  const saveHeld = (list) => {
    if (!writeHeldSales(list)) {
      toast.error('This browser could not save the sale on hold.');
      return false;
    }
    setHeld(list);
    return true;
  };
  const heldFromCart = () => ({
    id: `held_${newId()}`, at: new Date().toISOString(), customerId, customerName: customer.name, form,
    // Photos can fill the browser's storage; the catalog still has them.
    cart: cartRef.current.map(({ image, ...item }) => item),
  });
  const holdSale = () => {
    if (!cart.length) return;
    if (saveHeld([heldFromCart(), ...held])) {
      resetSale();
      toast.success('Sale put on hold');
    }
  };
  const resumeSale = (sale) => {
    const rest = held.filter((other) => other.id !== sale.id);
    if (!saveHeld(cartRef.current.length ? [heldFromCart(), ...rest] : rest)) return;
    updateCart(sale.cart);
    setCustomerId(sale.customerId || WALK_IN.id);
    setForm({ ...emptyForm(), ...(sale.form || {
      discountType: sale.discountType || 'amount', discountValue: sale.discountValue || '',
      taxPercent: sale.taxPercent || '', paymentMethod: sale.paymentMethod || 'Cash',
    }) });
    setDialog(null);
  };

  // ---------- Receipts ----------
  const printReceipt = async (sale, copy = false) => {
    try {
      const res = await printPosSlip(sale, { company, posCfg, copy });
      if (!res.ok) toast.error('Printing is blocked. Allow pop-ups and printing for this site.');
    } catch (err) {
      toast.error(messageOf(err, 'The slip did not print. Use Reprint.'));
    }
  };
  const sendWhatsApp = (sale) => {
    if (!sale.customerPhone) {
      toast.error('This sale has no phone number.');
      return;
    }
    if (!openWhatsAppChat(sale.customerPhone, posReceiptMessage(sale, company?.name)).ok) toast.error('Could not open WhatsApp.');
  };
  const makeInvoice = async () => {
    setBusy(true);
    try {
      const res = await ordersAPI.createInvoice(lastSale.id);
      navigate(res.data?.invoiceId ? `/invoices/${res.data.invoiceId}` : '/invoices');
    } catch (err) {
      toast.error(messageOf(err, 'Could not make the invoice.'));
    } finally {
      setBusy(false);
    }
  };
  const stampReceipt = async (file) => {
    if (stampInputRef.current) stampInputRef.current.value = '';
    if (!file) return;
    if (!isReceiptUploadFile(file)) {
      toast.error('Upload a PDF or image receipt.');
      return;
    }
    setStampBusy(true);
    try {
      const res = await printStampedReceipt(file, { company, posCfg });
      if (!res?.ok) toast.error('Printing is blocked. Allow pop-ups and printing for this site.');
    } catch (err) {
      toast.error(messageOf(err, 'Could not stamp the receipt.'));
    } finally {
      setStampBusy(false);
    }
  };

  // ---------- Checkout ----------
  const checkout = async () => {
    if (payingRef.current || !cart.length) return;
    if (!registerOpen) {
      setDialog({ type: 'open' });
      return;
    }
    if (tender.problem) {
      toast.error(tender.problem);
      if (tender.due > 0) customerRef.current?.focus();
      return;
    }
    if (!cart.every((item) => stockAllows(item, item.quantity))) return;
    payingRef.current = true;
    setPaying(true);
    const { subtotal, discount, tax, payable } = bill;
    const { received, change, due, collected } = tender;
    const lines = cart.map(({ image, ...item }) => item);
    // The same unsaved sale keeps its id, so trying again cannot save it twice.
    const signature = JSON.stringify([lines, customer.id, form]);
    if (saleRef.current.signature !== signature) saleRef.current = { signature, id: `order_${newId()}` };
    const method = form.paymentMethod;
    try {
      const playChime = collected > 0 ? preparePaymentChime() : undefined;
      const { data: saved = {} } = await ordersAPI.create({
        id: saleRef.current.id,
        customerId: customer.id,
        customerName: customer.name || 'Walk-in',
        customerPhone: String(customer.phone || '').trim(),
        products: lines,
        totalAmount: payable,
        advancePayment: collected,
        balanceAmount: due,
        status: 'Delivered',
        remarks: ['POS Sale', method,
          discount > 0 && `Disc ${form.discountType === 'percent' ? `${Number(form.discountValue)}% ` : ''}Rs ${discount} (sub ${subtotal})`,
          tax > 0 && `Tax ${tax}`, `By ${cashier}`, `Recv ${received}`, `Change ${change}`].filter(Boolean).join(' · '),
        docType: 'POS',
        paymentMethod: method,
        soldBy: cashier,
        cashier,
      });
      playChime?.();
      const sale = {
        id: saved.id,
        orderId: saved.orderId || saved.id,
        trackingNumber: saved.trackingNumber || '',
        shareToken: saved.shareToken || '',
        createdAt: new Date().toISOString(),
        customerName: saved.customerName || customer.name,
        customerPhone: saved.customerPhone || '',
        products: lines,
        totalAmount: payable,
        discount,
        tax,
        receivedAmount: received,
        changeBack: change,
        balanceAmount: due,
        paymentMethod: method,
        soldBy: cashier,
      };
      saleRef.current = { signature: '', id: '' };
      baseToast.dismiss();
      setLastSale(sale);
      try { sessionStorage.setItem(LAST_SALE_KEY, JSON.stringify(sale)); } catch { /* only used for reprints */ }
      if (saved._paymentError) toast.error(saved._paymentError);
      if (sale.customerPhone) applyServerNotificationHint(saved);
      resetSale();
      if (posCfg.autoPrint !== false) printReceipt(sale);
      loadProducts();
      loadRegister();
      if (due > 0) loadCustomers();
      if (!mobile) searchRef.current?.focus();
    } catch (err) {
      toast.error(messageOf(err, 'The sale was not saved. Try again.'));
    } finally {
      payingRef.current = false;
      setPaying(false);
    }
  };

  // ---------- Register ----------
  const runBusy = async (work, fallback) => {
    setBusy(true);
    try {
      await work();
      setDialog(null);
    } catch (err) {
      toast.error(messageOf(err, fallback));
    } finally {
      setBusy(false);
    }
  };
  const openRegister = (data) => runBusy(async () => {
    const res = await posRegisterAPI.open({ ...data, openedBy: cashier });
    setRegister({ ...EMPTY_REGISTER, current: res.data?.current || null, history: res.data?.history || [] });
    loadRegister();
  }, 'Could not open the register.');
  const closeRegister = (data) => runBusy(async () => {
    const { data: result } = await posRegisterAPI.close({ ...data, closedBy: cashier, confirmed: true });
    setRegister({ ...EMPTY_REGISTER, history: result.history || [] });
    const { filename, text } = buildRegisterClosingStatement(result.closed, company);
    downloadFile(new Blob([text], { type: 'text/plain;charset=utf-8;' }), filename);
    if (!printRegisterSlip(result.closed, { company }).ok) toast.error('Printing is blocked. The closing statement was downloaded.');
    toast.success('Register closed');
  }, 'Could not close the register.');
  const moveCash = (type, data) => runBusy(async () => {
    await (type === 'in' ? posRegisterAPI.cashIn : posRegisterAPI.cashOut)({ ...data, user: cashier });
    toast.success(type === 'in' ? 'Cash in saved' : 'Cash out saved');
    loadRegister();
  }, 'Could not save the cash entry.');
  const showClose = () => {
    if (cart.length) {
      toast.error('Finish, hold or clear this sale before closing the register.');
      return;
    }
    loadRegister();
    setDialog({ type: 'close' });
  };
  const addCustomer = (data) => runBusy(async () => {
    const { data: created } = await customersAPI.create(data);
    setCustomers((list) => [...list, created]);
    setCustomerId(created.id);
  }, 'Could not add the customer.');

  // ---------- Keyboard ----------
  const keysRef = useRef({});
  keysRef.current = {
    F2: () => { searchRef.current?.focus(); searchRef.current?.select(); },
    F4: () => { if (mobile) setSheetOpen(true); else receivedRef.current?.focus(); },
    F8: () => (cart.length ? holdSale() : setDialog({ type: 'held' })),
    F9: checkout,
  };
  useEffect(() => {
    const onKey = (event) => {
      if (event.repeat || !keysRef.current[event.key] || event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      if (document.querySelector('[role="dialog"]:not([data-pos-sheet])')) return;
      if (event.key === 'F2' || event.key === 'F4') {
        keysRef.current[event.key]();
        return;
      }
      // Leaving the quantity box saves what was typed; act on the cart after that.
      document.activeElement?.blur();
      setTimeout(() => keysRef.current[event.key]());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleKeypad = () => {
    setKeypad(!keypad);
    localStorage.setItem(KEYPAD_KEY, keypad ? '0' : '1');
  };

  const headerButton = 'h-9 shrink-0 gap-1.5 px-2.5 text-[13px] font-semibold text-white hover:bg-white/15 hover:text-white';
  const salePanel = (
    <aside
      className={mobile
        ? 'fixed inset-x-0 z-[65] mx-auto flex w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl outline-none'
        : 'flex min-h-0 min-w-0 flex-col border-l border-stone-300 bg-white'}
      style={mobile ? { bottom: viewport?.bottom ?? 0, height: viewport ? Math.min(760, viewport.height - 12) : '96dvh' } : undefined}
      data-testid="pos-sale-panel" data-pos-sheet={mobile ? '' : undefined} aria-label={mobile ? undefined : 'Current sale'}>
      {mobile && (
        <div className="flex shrink-0 items-center justify-between border-b border-stone-200 py-1.5 pl-4 pr-2">
          <DialogTitle className="font-display text-lg font-bold">Current sale</DialogTitle>
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11" disabled={paying} onClick={() => setSheetOpen(false)} aria-label="Close cart"><X /></Button>
        </div>
      )}
      <POSCustomer customers={customers} selected={customer} inputRef={customerRef}
        onSelect={(picked) => setCustomerId(picked?.id || WALK_IN.id)} onNew={(typed) => setDialog({ type: 'customer', typed })} />
      <div className="flex min-h-10 shrink-0 items-center gap-1 border-b border-stone-200 pl-3 pr-2">
        <h2 className="mr-auto text-sm font-bold text-ink">Cart{cart.length > 0 && <span className="font-medium text-stone-600"> · {cart.length} {cart.length === 1 ? 'item' : 'items'}, {pieces.toLocaleString('en-US')} pcs</span>}</h2>
        {!mobile && <Button type="button" variant="ghost" size="sm" aria-pressed={keypad} className={`px-2 ${keypad ? 'bg-orange-100 text-primary' : 'text-stone-600'}`} onClick={toggleKeypad} data-testid="pos-keypad-toggle"><Calculator />Keypad</Button>}
        {cart.length > 0 && (
          <>
            <Button type="button" variant="ghost" size="sm" className="px-2 text-stone-600" onClick={holdSale} data-testid="pos-hold"><Pause />Hold</Button>
            <Button type="button" variant="ghost" size="sm" className="px-2 text-stone-600 hover:bg-red-50 hover:text-red-700" onClick={resetSale} data-testid="pos-clear"><Trash2 />Clear</Button>
          </>
        )}
      </div>
      {keypad && !mobile && <POSKeypad item={cart.find((i) => lineKeyOf(i) === activeKey) || cart[cart.length - 1]} onQuantity={setQuantity} />}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {cart.length > 0 ? (
          <POSCart cart={cart} activeKey={activeKey} focus={focus} onActivate={setActiveKey} onQuantity={setQuantity}
            onRemove={(key) => updateCart(cartRef.current.filter((c) => lineKeyOf(c) !== key))}
            onMove={(from, to) => {
              const keys = cartRef.current.map(lineKeyOf);
              updateCart(arrayMove(cartRef.current, keys.indexOf(from), keys.indexOf(to)));
            }}
            onScan={(code) => !/^\d{1,7}$/.test(code) && scan(code)} onDone={focusSearch} />
        ) : lastSale ? (
          <div className="px-4 py-5" data-testid="pos-last-sale">
            <p className="text-sm text-stone-600">Last sale <b className="text-ink">{lastSale.orderId}</b></p>
            <p className="font-display text-2xl font-extrabold tabular-nums text-ink">Rs {slipMoney(lastSale.totalAmount)}</p>
            {lastSale.changeBack > 0 && <p className="mt-2 rounded-xl bg-emerald-700 px-3 py-2 font-display text-lg font-bold tabular-nums text-white" data-testid="pos-last-change">Give change Rs {slipMoney(lastSale.changeBack)}</p>}
            {lastSale.balanceAmount > 0 && <p className="mt-2 rounded-xl bg-amber-100 px-3 py-2 text-sm font-bold tabular-nums text-amber-950">Rs {slipMoney(lastSale.balanceAmount)} left on {lastSale.customerName}&rsquo;s account</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="border-stone-300" onClick={() => printReceipt(lastSale, true)} data-testid="pos-reprint"><Printer />Reprint</Button>
              {lastSale.customerPhone && <Button type="button" variant="outline" className="border-stone-300" onClick={() => sendWhatsApp(lastSale)}><WhatsAppIcon className="h-4 w-4" />WhatsApp</Button>}
              <Button type="button" variant="outline" className="border-stone-300" disabled={busy || !lastSale.id} onClick={makeInvoice}><FileText />Invoice</Button>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-6 text-center text-stone-600">
            <ShoppingCart className="mb-1 h-8 w-8 text-stone-300" aria-hidden="true" />
            <p className="font-semibold text-ink">Tap a product to start</p>
            <p className="text-sm">Then type how many. Enter takes you back to search.</p>
          </div>
        )}
      </div>
      <POSCheckout bill={bill} tender={tender} form={form} onForm={patchForm} adjusting={adjusting} onAdjusting={setAdjusting} receivedRef={receivedRef}
        busy={paying} disabled={!cart.length || !registerOpen} autoPrint={posCfg.autoPrint !== false} onPay={checkout} />
    </aside>
  );

  return (
    <div className="erp-pos relative flex h-full min-h-0 flex-col bg-[#f6f1eb] text-ink" data-testid="pos-page">
      <header className="erp-page-banner erp-page-banner--compact flex h-[52px] shrink-0 items-center gap-1 px-2 text-white sm:px-3" data-testid="pos-toolbar">
        <Button type="button" variant="ghost" size="icon" className="shrink-0 text-white hover:bg-white/15 hover:text-white" onClick={() => navigate('/overview')} data-testid="pos-back" aria-label="Back to Dashboard"><ArrowLeft /></Button>
        <div className="mr-auto min-w-0 leading-tight">
          <h1 className="truncate font-display text-base font-bold">Point of sale</h1>
          <p className="truncate text-xs">
            {!registerReady ? 'Checking the register…' : registerOpen
              ? <>Register open<span className="hidden md:inline"> since {new Date(register.current.openedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span></>
              : 'Register closed'}
            <span className="hidden xl:inline"> · {cashier} · <Clock /></span>
          </p>
        </div>
        {held.length > 0 && <Button type="button" variant="ghost" size="sm" className={`${headerButton} bg-white/15`} onClick={() => setDialog({ type: 'held' })} data-testid="pos-held"><Pause />On hold<span className="rounded-full bg-white px-1.5 text-xs font-bold text-primary">{held.length}</span></Button>}
        {registerOpen && (
          <div className="hidden items-center gap-1 md:flex">
            <Button type="button" variant="ghost" size="sm" className={headerButton} onClick={() => setDialog({ type: 'in' })} data-testid="pos-cash-in"><ArrowDownToLine />Cash in</Button>
            <Button type="button" variant="ghost" size="sm" className={headerButton} onClick={() => setDialog({ type: 'out' })} data-testid="pos-cash-out"><ArrowUpFromLine />Cash out</Button>
            <Button type="button" variant="ghost" size="sm" className={headerButton} onClick={showClose} data-testid="pos-close-register"><Lock />Close register</Button>
          </div>
        )}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="icon" variant="ghost" className="h-10 w-10 shrink-0 text-white hover:bg-white/15 hover:text-white" aria-label="More POS actions" data-testid="pos-more"><MoreHorizontal className="!size-5" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 [&_[role=menuitem]]:min-h-10 [&_[role=menuitem]]:gap-2 [&_svg]:h-4 [&_svg]:w-4">
            {registerOpen && (
              <div className="md:hidden">
                <DropdownMenuItem onSelect={() => setDialog({ type: 'in' })}><ArrowDownToLine />Cash in</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog({ type: 'out' })}><ArrowUpFromLine />Cash out</DropdownMenuItem>
                <DropdownMenuItem onSelect={showClose}><Lock />Close register</DropdownMenuItem>
                <DropdownMenuSeparator />
              </div>
            )}
            <DropdownMenuItem disabled={!lastSale} onSelect={() => printReceipt(lastSale, true)}><Printer />Reprint last slip</DropdownMenuItem>
            <DropdownMenuItem disabled={stampBusy} onSelect={() => stampInputRef.current?.click()} data-testid="pos-stamp-receipt"><FileUp />{stampBusy ? 'Stamping…' : 'Stamp a PDF receipt'}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate('/accounts/pos-statement')}><BookOpen />POS statement</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate('/pos/settings')}><Settings />POS settings</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <input ref={stampInputRef} type="file" accept={receiptAcceptAttr()} className="hidden" data-testid="pos-stamp-file" onChange={(e) => stampReceipt(e.target.files?.[0])} />
      </header>

      {registerReady && !registerOpen && (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 bg-ink px-4 py-2.5 text-sm font-semibold text-white" data-testid="pos-register-lock">
          Open the register to start selling.
          <Button type="button" size="sm" onClick={() => setDialog({ type: 'open' })}><Unlock />Open register</Button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_410px]">
        <POSCatalog products={products} loading={productsLoading} layout={layout} cartCounts={cartCounts}
          search={search} onSearch={setSearch} onSubmitSearch={submitSearch} searchRef={searchRef} stockLimited={stockLimited}
          onPick={pickProduct} onBook={bookOrder} onAddProduct={() => navigate('/warehouse/products?new=1')} barcodeOn={posCfg.barcodeScan !== false} />
        {!mobile && salePanel}
      </div>

      {mobile && (
        <footer className="shrink-0 border-t border-stone-200 bg-white px-3 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-2" data-testid="pos-mobile-dock">
          <Button ref={cartButtonRef} className="h-[52px] w-full justify-between rounded-xl px-4 text-base font-bold" onClick={() => setSheetOpen(true)} aria-haspopup="dialog" data-testid="pos-open-cart">
            <span className="flex items-center gap-2"><ShoppingCart className="!size-5" />{cart.length ? `${cart.length} ${cart.length === 1 ? 'item' : 'items'}` : 'Cart'}</span>
            <span className="tabular-nums" data-testid="pos-mobile-total">Rs {slipMoney(bill.payable)}</span>
          </Button>
        </footer>
      )}
      {mobile && (
        <Dialog open={sheetOpen} onOpenChange={(open) => { if (open || !paying) setSheetOpen(open); }}>
          <DialogPortal>
            <DialogOverlay className="z-[64] bg-black/55" />
            <DialogSurface asChild aria-describedby={undefined}
              onOpenAutoFocus={(event) => { event.preventDefault(); event.currentTarget.focus(); }}
              onCloseAutoFocus={(event) => { event.preventDefault(); cartButtonRef.current?.focus({ preventScroll: true }); }}>
              {salePanel}
            </DialogSurface>
          </DialogPortal>
        </Dialog>
      )}

      {dialog?.type === 'open' && <OpenRegisterDialog busy={busy} onClose={() => setDialog(null)} onOpen={openRegister} />}
      {dialog?.type === 'close' && <CloseRegisterDialog register={register} busy={busy} onClose={() => setDialog(null)} onSubmit={closeRegister} />}
      {(dialog?.type === 'in' || dialog?.type === 'out') && <CashMovementDialog type={dialog.type} busy={busy} onClose={() => setDialog(null)} onSubmit={(data) => moveCash(dialog.type, data)} />}
      {dialog?.type === 'customer' && <NewCustomerDialog initial={dialog.typed || ''} busy={busy} onClose={() => setDialog(null)} onSubmit={addCustomer} />}
      {dialog?.type === 'held' && <HeldSalesDialog sales={held} onClose={() => setDialog(null)} onResume={resumeSale} onRemove={(sale) => saveHeld(held.filter((other) => other.id !== sale.id))} />}
      {dialog?.type === 'variation' && (
        <VariationDialog product={dialog.product} chosen={dialog.chosen} onClose={() => setDialog(null)}
          onCloseAutoFocus={(event) => { if (!mobile) event.preventDefault(); }}
          onPick={(ids) => { setDialog(null); addProduct(dialog.product, ids, { scanned: dialog.scanned }); if (dialog.scanned) focusSearch(); }} />
      )}
    </div>
  );
};

export default POS;
