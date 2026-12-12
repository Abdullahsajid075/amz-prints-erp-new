import { preparePaymentChime } from '@/utils/paymentSound';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext, PointerSensor, KeyboardSensor, useSensor, useSensors, closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext, useSortable, horizontalListSortingStrategy, verticalListSortingStrategy, sortableKeyboardCoordinates, arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { productsAPI, ordersAPI, invoicesAPI, customersAPI, posRegisterAPI, settingsAPI } from '@/services/api';
import { applyServerNotificationHint, openWhatsAppChat } from '@/services/notifications';
import { formatCurrency } from '@/utils/helpers';
import { customerMatchesQuery } from '@/utils/customerSearch';
import { findProductByBarcode, productMatchesQuery } from '@/utils/productSearch';
import { printPosSlip, buildPosWhatsAppReceipt } from '@/utils/posSlip';
import { printStampedReceipt, receiptAcceptAttr, isReceiptUploadFile } from '@/utils/posStampedReceipt';
import { mergePosSettings, mergeInventorySettings } from '@/utils/moduleSettings';
import { buildRegisterClosingStatement } from '@/utils/registerClosingStatement';
import { downloadFile } from '@/utils/documentFilename';
import { usePosCartLayout } from '@/hooks/usePosCartLayout';
import { useBrand } from '@/context/BrandContext';
import POSQuantityPad from './POSQuantityPad';
import { Content as DialogSurface } from '@radix-ui/react-dialog';
import {
  Search, Plus, Minus, Trash2, Printer, PackagePlus, UserPlus, Package, Wrench,
  Lock, Unlock, BookOpen, Settings, Clock, LayoutGrid, Pause, RotateCcw,
  Banknote, CreditCard, Building2, Quote, ArrowDownLeft, Coins, ShoppingCart, X,
  FileUp, ArrowUpCircle, ArrowDownCircle, GripVertical, ArrowLeft, ChevronDown, MoreHorizontal,
} from 'lucide-react';
import { WhatsAppIcon } from '@/components/shared/WhatsAppIcon';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { useAuth, getUserDisplayName } from '@/context/AuthContext';
import { productImageSrc, catalogFieldsForOrderLine } from '@/utils/productImage';
import { isServiceItem, tracksInventory } from '@/utils/inventoryTrack';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogPortal, DialogOverlay } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';

const WALK_IN = { id: 'cust_walkin', name: 'Walk-in', phone: '' };
const HOLD_KEY = 'amz_pos_held_sale';
const LAST_SALE_KEY = 'amz_pos_last_sale';

// Drag-and-drop category chip — reorders the persisted per-user category
// layout (usePosCartLayout) while still being a normal click-to-filter chip.
function SortableCategoryChip({ id, label, active, accent, onSelect }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : undefined,
  };
  return (
    <button
      ref={setNodeRef}
      style={{ ...style, ...(active ? { backgroundColor: accent } : undefined) }}
      type="button"
      onClick={onSelect}
      className={`shrink-0 h-8 px-2 rounded-lg text-sm font-semibold border cursor-grab active:cursor-grabbing touch-none ${
        active ? 'text-white border-transparent' : 'bg-white text-slate-600 border-slate-200 hover:border-orange-200'
      }`}
      data-testid={`pos-category-${id}`}
      aria-roledescription="Draggable category chip. Press space or enter to pick up, arrow keys to move."
      {...attributes}
      {...listeners}
    >
      {label}
    </button>
  );
}

// Drag-and-drop cart line — reordering is live/per-sale (not persisted); the
// drag handle is a dedicated grip icon so it never steals clicks from the
// qty +/- buttons, quantity input, or the delete button in the same row.
function SortableCartLine({ id, index, item, children }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
    zIndex: isDragging ? 10 : undefined,
  };
  return (
    <div ref={setNodeRef} style={style} data-testid={`pos-cart-line-${item.productId}`} className="rounded-lg border border-stone-200 bg-white p-1.5">
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="mt-0.5 shrink-0 cursor-grab active:cursor-grabbing touch-none text-slate-300 hover:text-slate-500"
          aria-roledescription="Drag to reorder cart line"
          data-testid={`pos-cart-drag-${item.productId}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <span className="text-[11px] text-slate-400 font-semibold mt-0.5">{index + 1}</span>
        {children}
      </div>
    </div>
  );
}

const POS = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { company, primary } = useBrand();
  const accent = primary || '#c84208';
  const cashier = getUserDisplayName(user) || 'Cashier';

  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState([]);
  const [customerId, setCustomerId] = useState(WALK_IN.id);
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerListOpen, setCustomerListOpen] = useState(false);
  const [activeCustomerIndex, setActiveCustomerIndex] = useState(-1);
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [discountType, setDiscountType] = useState('amount');
  const [discountValue, setDiscountValue] = useState('');
  const [taxPercent, setTaxPercent] = useState('');
  const [receivedAmount, setReceivedAmount] = useState('');
  const [waPhone, setWaPhone] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);
  const [lastSale, setLastSale] = useState(() => {
    try {
      const raw = sessionStorage.getItem(LAST_SALE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [register, setRegister] = useState({ current: null, history: [], totals: {} });
  const [openDlg, setOpenDlg] = useState(false);
  const [closeDlg, setCloseDlg] = useState(false);
  const [openingFloat, setOpeningFloat] = useState('0');
  const [countedCash, setCountedCash] = useState('');
  const [regNote, setRegNote] = useState('');
  const [regBusy, setRegBusy] = useState(false);
  const [confirmedClose, setConfirmedClose] = useState(false);
  const [cashDlg, setCashDlg] = useState(null); // 'in' | 'out' | null
  const [cashAmount, setCashAmount] = useState('');
  const [cashReason, setCashReason] = useState('');
  const [cashNote, setCashNote] = useState('');
  const [cashBusy, setCashBusy] = useState(false);
  const [posCfg, setPosCfg] = useState(mergePosSettings({}));
  const [invCfg, setInvCfg] = useState(mergeInventorySettings({}));
  const [clock, setClock] = useState(() => new Date());
  const [registerReady, setRegisterReady] = useState(false);
  const [varPick, setVarPick] = useState(null);
  const [quantitySelection, setQuantitySelection] = useState(null);
  const [quantityDraft, setQuantityDraft] = useState('');
  const [quantityError, setQuantityError] = useState('');
  const [mobilePane, setMobilePane] = useState(null);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  const [viewport, setViewport] = useState(null);
  const [stampBusy, setStampBusy] = useState(false);
  const stampInputRef = useRef(null);
  const productSearchRef = useRef(null);
  const quantityInputRef = useRef(null);
  const cartButtonRef = useRef(null);
  const sheetHeadingRef = useRef(null);
  const sheetReturnFocusRef = useRef(null);

  useEffect(() => {
    const breakpoint = window.matchMedia('(max-width: 1023px)');
    const update = () => {
      setMobile(breakpoint.matches);
      if (!breakpoint.matches) setMobilePane(null);
    };
    breakpoint.addEventListener('change', update);
    return () => breakpoint.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!mobile) return undefined;
    const visual = window.visualViewport;
    const resize = () => {
      const height = visual?.height ?? window.innerHeight;
      const bottom = Math.max(0, window.innerHeight - height - (visual?.offsetTop ?? 0));
      setViewport((current) => current?.height === height && current.bottom === bottom ? current : { height, bottom });
    };
    resize();
    window.addEventListener('resize', resize);
    visual?.addEventListener('resize', resize);
    visual?.addEventListener('scroll', resize);
    return () => {
      window.removeEventListener('resize', resize);
      visual?.removeEventListener('resize', resize);
      visual?.removeEventListener('scroll', resize);
    };
  }, [mobile]);

  useEffect(() => {
    if (!mobile && quantitySelection && !varPick) quantityInputRef.current?.focus();
  }, [mobile, quantitySelection, varPick]);

  const loadProducts = useCallback(async () => {
    try {
      const res = await productsAPI.getAll();
      setProducts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load products');
    }
  }, []);

  const loadCustomers = useCallback(async () => {
    try {
      const res = await customersAPI.getAll();
      setCustomers(Array.isArray(res.data) ? res.data : []);
    } catch {
      setCustomers([]);
    }
  }, []);

  const loadRegister = useCallback(async () => {
    try {
      const res = await posRegisterAPI.get();
      setRegister(res.data || { current: null, history: [], totals: {} });
    } catch {
      setRegister({ current: null, history: [], totals: {} });
    } finally {
      setRegisterReady(true);
    }
  }, []);

  useEffect(() => { loadProducts(); loadCustomers(); }, [loadProducts, loadCustomers]);
  useEffect(() => { loadRegister(); }, [loadRegister]);
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    settingsAPI.get().then((res) => {
      const data = res.data || {};
      const nextPos = mergePosSettings(data);
      setPosCfg(nextPos);
      setInvCfg(mergeInventorySettings(data));
      if (nextPos.defaultPayment) setPaymentMethod(nextPos.defaultPayment);
    }).catch(() => {});
  }, []);

  const registerOpen = !!register.current;

  useEffect(() => {
    if (!registerReady) return undefined;
    if (registerOpen) {
      setOpenDlg(false);
      return undefined;
    }
    setOpenDlg(true);
    return undefined;
  }, [registerReady, registerOpen]);

  const selectedCustomer = useMemo(() => {
    if (!customerId || customerId === WALK_IN.id) {
      const existingWalk = customers.find((c) => {
        const n = String(c.name || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
        return c.id === WALK_IN.id || n === 'walkin' || n === 'walking';
      });
      return existingWalk || WALK_IN;
    }
    return customers.find((c) => c.id === customerId) || WALK_IN;
  }, [customerId, customers]);

  useEffect(() => {
    setWaPhone(String(selectedCustomer?.phone || ''));
  }, [selectedCustomer?.id, selectedCustomer?.phone]);

  const customerOptions = useMemo(() => {
    const walk = customers.find((c) => {
      const n = String(c.name || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
      return c.id === WALK_IN.id || n === 'walkin' || n === 'walking';
    });
    const rest = customers.filter((c) => c !== walk && c.id !== WALK_IN.id);
    return [walk || WALK_IN, ...rest.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))];
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim();
    if (!q) return customerOptions.slice(0, 60);
    return customerOptions.filter((c) => customerMatchesQuery(c, q)).slice(0, 60);
  }, [customerOptions, customerQuery]);

  const selectCustomer = (customer) => {
    setCustomerId(customer.id);
    setCustomerQuery('');
    setActiveCustomerIndex(-1);
    setCustomerListOpen(false);
  };

  const handleCustomerKeys = (event) => {
    if (event.key === 'Escape') {
      setCustomerListOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setCustomerListOpen(true);
      const lastIndex = filteredCustomers.length - 1;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = Math.max(0, Math.min(activeCustomerIndex + step, lastIndex));
      setActiveCustomerIndex(lastIndex < 0 ? -1 : next);
      if (lastIndex >= 0) requestAnimationFrame(() => {
        document.getElementById(`pos-customer-option-${next}`)?.scrollIntoView({ block: 'nearest' });
      });
      return;
    }
    if (event.key === 'Enter' && customerListOpen) {
      event.preventDefault();
      const next = filteredCustomers[activeCustomerIndex] || (filteredCustomers.length === 1 && filteredCustomers[0]);
      if (next) selectCustomer(next);
    }
  };

  const defaultCategories = useMemo(() => {
    const set = new Set();
    products.forEach((p) => {
      const c = String(p.category || '').trim();
      if (c) set.add(c);
    });
    return ['all', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [products]);

  const {
    categories, reorder: reorderCategory, resetLayout: resetCategoryLayout, isCustomized: categoryLayoutCustomized,
  } = usePosCartLayout(user?.id, defaultCategories);

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleCategoryDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    reorderCategory(active.id, over.id);
  };

  const handleCartDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setCart((prev) => {
      const fromIndex = prev.findIndex((c) => lineKeyOf(c) === active.id);
      const toIndex = prev.findIndex((c) => lineKeyOf(c) === over.id);
      if (fromIndex === -1 || toIndex === -1) return prev;
      return arrayMove(prev, fromIndex, toIndex);
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim();
    return products.filter((p) => {
      if (category !== 'all' && String(p.category || '') !== category) return false;
      if (!q) return true;
      return productMatchesQuery(p, q);
    });
  }, [products, category, search]);

  const availableStock = (product, variationId = '') => {
    if (variationId && Array.isArray(product?.variations)) {
      const found = product.variations.find((v) => String(v.id) === String(variationId));
      if (found && found.stock != null && found.stock !== '') return Number(found.stock) || 0;
    }
    return Number(product?.stock ?? 0) || 0;
  };

  const stockGuard = (product, nextQty, variationId = '', reportError = toast.error) => {
    if (!product || !invCfg.trackStock) return true;
    if (!tracksInventory(product)) return true;
    const stock = availableStock(product, variationId);
    if (stock <= 0) {
      reportError(`${product.name} is out of stock. Book an order instead.`);
      return false;
    }
    if (nextQty > stock) {
      reportError(`Inventory block: only ${stock} of ${product.name} in stock`);
      return false;
    }
    return true;
  };

  const catalogLine = (product, chosen) => {
    const fields = catalogFieldsForOrderLine(product, chosen);
    const rate = Number(fields.rate || product.rate || product.basePrice || product.effectivePrice || 0);
    return {
      productId: product.id,
      variationId: chosen?.id || '',
      variationName: fields.variationName || '',
      productType: product.productType,
      trackInventory: tracksInventory(product),
      name: fields.name || product.name,
      rate,
      size: fields.size || product.size || '',
      material: fields.material || product.material || '',
      sku: fields.sku || '',
      image: chosen?.image || productImageSrc(product),
    };
  };

  const addToCart = (product, variation, quantity, reportError = toast.error) => {
    if (!register.current || !Number.isSafeInteger(quantity) || quantity <= 0) return false;
    const line = catalogLine(product, variation);
    const key = lineKeyOf(line);
    const existing = cart.find((item) => lineKeyOf(item) === key);
    const nextQty = (existing?.quantity || 0) + quantity;
    if (!Number.isSafeInteger(nextQty)) {
      reportError('Enter a smaller quantity.');
      return false;
    }
    if (!stockGuard(product, nextQty, line.variationId, reportError)) return false;
    setCart((prev) => {
      const index = prev.findIndex((item) => lineKeyOf(item) === key);
      if (index < 0) return [...prev, { ...line, quantity }];
      return prev.map((item, i) => i === index ? { ...item, quantity: item.quantity + quantity } : item);
    });
    return true;
  };

  const chooseProduct = (product, variation = null, quickAdd = false) => {
    if (!register.current) {
      toast.error('Open the cash register first');
      setOpenDlg(true);
      return;
    }
    const variations = Array.isArray(product.variations) ? product.variations : [];
    if (variations.length > 1 && !variation) {
      setVarPick({ product, quickAdd });
      return;
    }
    const chosen = variation || variations[0] || null;
    setVarPick(null);
    if (quickAdd) {
      addToCart(product, chosen, 1);
    } else {
      changeQuantityDraft('');
      setQuantitySelection({ product, variation: chosen, ...catalogLine(product, chosen) });
      if (mobile) {
        sheetReturnFocusRef.current = document.activeElement;
        setMobilePane('quantity');
      }
    }
  };

  const changeQuantityDraft = (value) => {
    setQuantityDraft(value);
    setQuantityError('');
  };

  const addSelectedQuantity = (quantity) => {
    if (!quantitySelection) return;
    const { product, variation } = quantitySelection;
    const typedQuantity = document.activeElement === quantityInputRef.current;
    if (addToCart(product, variation, quantity, setQuantityError)) {
      changeQuantityDraft('');
      setQuantitySelection(null);
      setSearch('');
      if (mobile) {
        sheetReturnFocusRef.current = typedQuantity ? productSearchRef.current : cartButtonRef.current;
        setMobilePane(null);
      } else {
        productSearchRef.current?.focus();
      }
    } else {
      quantityInputRef.current?.select();
    }
  };

  const scanBarcodeIntoCart = (rawCode) => {
    if (posCfg.barcodeScan === false) return false;
    const hit = findProductByBarcode(products, rawCode);
    if (!hit) return false;
    chooseProduct(hit.product, hit.variation, true);
    setSearch('');
    return true;
  };

  const lineKeyOf = (item) => `${item.productId}::${item.variationId || ''}`;

  const matchesCartItem = (c, item, list) => {
    if (typeof item !== 'string') return lineKeyOf(c) === lineKeyOf(item);
    const first = list.findIndex((x) => String(x.productId) === String(item));
    return list.indexOf(c) === first;
  };

  const updateQty = (item, delta) => {
    setCart((prev) => prev
      .map((c) => {
        if (!matchesCartItem(c, item, prev)) return c;
        const nextQty = c.quantity + delta;
        const catalog = products.find((p) => p.id === c.productId);
        if (delta > 0 && catalog && !stockGuard(catalog, nextQty, c.variationId)) return c;
        return { ...c, quantity: nextQty };
      })
      .filter((c) => c.quantity > 0));
  };

  const setQtyManual = (item, raw) => {
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n)) return;
    setCart((prev) => prev
      .map((c) => {
        if (!matchesCartItem(c, item, prev)) return c;
        const catalog = products.find((p) => p.id === c.productId);
        if (catalog && n > c.quantity && !stockGuard(catalog, n, c.variationId)) return c;
        return { ...c, quantity: Math.max(0, n) };
      })
      .filter((c) => c.quantity > 0));
  };

  const removeCartLine = (item) => {
    const key = lineKeyOf(item);
    setCart((prev) => prev.filter((c) => lineKeyOf(c) !== key));
  };

  const clearCart = () => {
    setCart([]);
    setQuantitySelection(null);
    changeQuantityDraft('');
    setDiscountValue('');
    setDiscountType('amount');
    setTaxPercent('');
    setReceivedAmount('');
  };

  const newSale = () => {
    clearCart();
    setCustomerId(WALK_IN.id);
    setCustomerQuery('');
    toast.message('New sale');
  };

  const holdSale = () => {
    if (!cart.length) {
      toast.error('Cart is empty');
      return;
    }
    try {
      sessionStorage.setItem(HOLD_KEY, JSON.stringify({
        cart, customerId, discountType, discountValue, taxPercent, paymentMethod, waPhone,
      }));
      clearCart();
      toast.success('Sale held. Choose Resume sale to continue.');
    } catch {
      toast.error('Could not hold sale');
    }
  };

  const restoreHold = () => {
    try {
      const raw = sessionStorage.getItem(HOLD_KEY);
      if (!raw) {
        toast.message('No held sale');
        return;
      }
      const held = JSON.parse(raw);
      setCart(Array.isArray(held.cart) ? held.cart : []);
      setCustomerId(held.customerId || WALK_IN.id);
      setDiscountType(held.discountType || 'amount');
      setDiscountValue(held.discountValue || '');
      setTaxPercent(held.taxPercent || '');
      setPaymentMethod(held.paymentMethod || 'Cash');
      setWaPhone(held.waPhone || '');
      sessionStorage.removeItem(HOLD_KEY);
      toast.success('Held sale restored');
    } catch {
      toast.error('Could not restore held sale');
    }
  };

  const subtotal = useMemo(() => cart.reduce((s, i) => s + i.quantity * i.rate, 0), [cart]);
  const discountAmount = useMemo(() => {
    const raw = Number(discountValue) || 0;
    if (raw <= 0 || subtotal <= 0) return 0;
    if (discountType === 'percent') return Math.min(subtotal, Math.round((subtotal * Math.min(100, raw)) / 100));
    return Math.min(subtotal, Math.max(0, raw));
  }, [discountType, discountValue, subtotal]);
  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const taxAmount = useMemo(() => {
    const p = Number(taxPercent) || 0;
    if (p <= 0) return 0;
    return Math.round((afterDiscount * Math.min(100, p)) / 100);
  }, [taxPercent, afterDiscount]);
  const payable = Math.max(0, afterDiscount + taxAmount);
  const receivedNum = Number(receivedAmount);
  const cashReceived = Number.isFinite(receivedNum) && String(receivedAmount).trim() !== ''
    ? Math.max(0, receivedNum)
    : payable;
  const changeBack = Math.max(0, cashReceived - payable);
  const dueLeft = Math.max(0, payable - cashReceived);
  const isShortPay = dueLeft > 0.009;

  const setTender = (n) => setReceivedAmount(String(Math.max(0, Math.round(Number(n) || 0))));
  const addTender = (n) => setTender(cashReceived + n);

  const rememberSale = (sale) => {
    setLastSale(sale);
    try { sessionStorage.setItem(LAST_SALE_KEY, JSON.stringify(sale)); } catch { /* ignore */ }
  };

  const printReceipt = async (sale) => {
    if (!sale) {
      toast.error('No recent sale — complete a sale first');
      return;
    }
    const res = await printPosSlip({
      ...sale,
      paymentMethod: sale.paymentMethod || paymentMethod,
    }, { company, posCfg });
    if (!res.ok) toast.error('Print dialog blocked — allow printing for POS slip');
    else toast.message('Receipt sent to default printer');
  };

  const stampUploadedReceipt = async (file) => {
    if (!file) return;
    if (!isReceiptUploadFile(file)) {
      toast.error('Upload a PDF or image receipt');
      return;
    }
    setStampBusy(true);
    try {
      const res = await printStampedReceipt(file, { company, posCfg });
      if (!res?.ok) toast.error('Print dialog blocked — allow printing for POS stamp');
      else toast.message('Stamped receipt sent to POS printer (services + WR)');
    } catch (err) {
      toast.error(err?.message || 'Could not stamp receipt');
    } finally {
      setStampBusy(false);
      if (stampInputRef.current) stampInputRef.current.value = '';
    }
  };

  const sendPosWhatsApp = (sale, phoneOverride) => {
    const phone = String(phoneOverride || sale?.customerPhone || waPhone || '').trim();
    if (!phone) {
      toast.error('Enter WhatsApp number');
      return;
    }
    if (!sale) {
      toast.error('Complete a sale first');
      return;
    }
    const result = openWhatsAppChat(phone, buildPosWhatsAppReceipt({ ...sale, customerPhone: phone }, company));
    if (!result.ok) toast.error('Could not open WhatsApp');
    else toast.message('WhatsApp receipt opened — tap Send');
  };

  const checkout = async () => {
    if (!cart.length) {
      toast.error('Cart is empty');
      return;
    }
    if (!register.current) {
      toast.error('Open the cash register first — opening float is required');
      setOpenDlg(true);
      return;
    }
    const blocked = cart.find((item) => {
      const catalog = products.find((p) => p.id === item.productId);
      if (!catalog || !invCfg.trackStock || !tracksInventory(catalog)) return false;
      const stock = availableStock(catalog, item.variationId);
      return stock <= 0 || item.quantity > stock;
    });
    if (blocked) {
      toast.error(`POS sale cannot proceed — ${blocked.name} is out of stock or short. Book an order instead.`);
      return;
    }
    setCheckingOut(true);
    try {
      const productsPayload = cart.map(({ productId, variationId, variationName, productType, trackInventory, name, quantity, rate, size, material, sku }) => ({
        productId,
        variationId,
        variationName,
        productType,
        trackInventory: trackInventory !== false && !String(productId || '').startsWith('calc_'),
        name,
        quantity,
        rate,
        size,
        material,
        sku,
      }));
      const cust = selectedCustomer || WALK_IN;
      const phoneForSale = String(waPhone || cust.phone || '').trim();
      const discNote = discountAmount > 0
        ? ` · Disc ${discountType === 'percent' ? `${Number(discountValue) || 0}%` : ''} Rs ${discountAmount} (sub ${subtotal})`
        : '';
      const payload = {
        customerId: cust.id || WALK_IN.id,
        customerName: cust.name || 'Walk-in',
        customerPhone: phoneForSale,
        products: productsPayload,
        totalAmount: payable,
        advancePayment: payable,
        balanceAmount: 0,
        status: 'Delivered',
        remarks: `POS Sale · ${paymentMethod}${discNote} · By ${cashier} · Recv ${cashReceived} · Change ${changeBack}`,
        docType: 'POS',
        paymentMethod,
        soldBy: cashier,
        cashier,
      };
      const playChime = payable > 0 ? preparePaymentChime() : undefined;
      const created = await ordersAPI.create(payload);
      playChime?.();
      const sale = {
        ...payload,
        customerName: created.data?.customerName || payload.customerName,
        customerPhone: phoneForSale || created.data?.customerPhone || payload.customerPhone,
        orderId: created.data?.orderId || created.data?.id,
        id: created.data?.id,
        date: new Date().toLocaleString(),
        paymentMethod,
        subtotal,
        discount: discountAmount,
        tax: taxAmount,
        receivedAmount: cashReceived,
        changeBack,
        shareToken: created.data?.shareToken || created.data?.invoiceShareToken || '',
        trackingNumber: created.data?.trackingNumber || '',
        invoiceUrl: created.data?.shareToken
          ? `${window.location.origin}/invoice/${created.data.shareToken}`
          : '',
      };
      rememberSale(sale);
      toast.success(
        sale.changeBack > 0
          ? `Sale ${sale.orderId} · paid ${formatCurrency(sale.receivedAmount)} · change ${formatCurrency(sale.changeBack)}`
          : `Sale ${sale.orderId} completed`
      );
      if (created.data?._invoiceError) toast.error(created.data._invoiceError);
      else if (created.data?.invoiceNumber) toast.message(`Invoice ${created.data.invoiceNumber} created`);
      if (sale.customerPhone && applyServerNotificationHint(created.data)) {
        toast.message('WhatsApp opened — tap Send');
      }
      newSale();
      printReceipt(sale);
      loadProducts();
      loadRegister();
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || err.message || 'Checkout failed');
    } finally {
      setCheckingOut(false);
    }
  };

  const openShift = async () => {
    setRegBusy(true);
    try {
      await posRegisterAPI.open({
        openingFloat: Number(openingFloat) || 0,
        note: regNote,
        openedBy: cashier,
      });
      toast.success('Cash register opened');
      setOpenDlg(false);
      setRegNote('');
      loadRegister();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not open register');
    } finally {
      setRegBusy(false);
    }
  };

  const closeShift = async () => {
    if (!confirmedClose) {
      toast.error('Tick the confirmation box — counted cash vs expected cash (Z-report)');
      return;
    }
    setRegBusy(true);
    try {
      const res = await posRegisterAPI.close({
        countedCash: Number(countedCash) || 0,
        note: regNote,
        closedBy: cashier,
        confirmed: true,
      });
      const closed = res.data?.closed;
      const v = Number(closed?.variance || 0);
      toast.success(`Z-report posted · variance ${formatCurrency(v)}`);
      if (closed) {
        try {
          const { filename, text } = buildRegisterClosingStatement(closed, company);
          downloadFile(new Blob([text], { type: 'text/plain;charset=utf-8;' }), filename);
        } catch (e) {
          console.error('Could not auto-download closing statement', e);
        }
      }
      setCloseDlg(false);
      setConfirmedClose(false);
      setRegNote('');
      loadRegister();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not close register');
    } finally {
      setRegBusy(false);
    }
  };

  const openCashDlg = (type) => {
    setCashAmount('');
    setCashReason('');
    setCashNote('');
    setCashDlg(type);
  };

  const submitCashMovement = async () => {
    const amount = Number(cashAmount) || 0;
    if (!(amount > 0)) {
      toast.error('Enter a valid amount');
      return;
    }
    if (!cashReason.trim()) {
      toast.error('Reason is required');
      return;
    }
    setCashBusy(true);
    try {
      const call = cashDlg === 'in' ? posRegisterAPI.cashIn : posRegisterAPI.cashOut;
      await call({ amount, reason: cashReason.trim(), note: cashNote, user: cashier });
      toast.success(cashDlg === 'in' ? 'Cash in recorded' : 'Cash out recorded');
      setCashDlg(null);
      loadRegister();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not record cash movement');
    } finally {
      setCashBusy(false);
    }
  };

  const convertLastToInvoice = async () => {
    if (!lastSale) {
      toast.error('Complete a sale first');
      return;
    }
    try {
      const inv = {
        invoiceNumber: `INV-POS-${Date.now().toString().slice(-6)}`,
        orderId: lastSale.orderId || '',
        customerName: lastSale.customerName || 'Walk-in',
        customerPhone: lastSale.customerPhone || '',
        items: (lastSale.products || []).map((p) => ({
          name: p.name, quantity: p.quantity, rate: p.rate, size: p.size || '', material: p.material || '',
        })),
        paidAmount: lastSale.totalAmount || 0,
        taxRate: 0,
        discount: Number(lastSale.discount) || 0,
        previousBalance: 0,
        notes: 'Converted from POS sale',
        date: new Date().toISOString().slice(0, 10),
      };
      const created = await invoicesAPI.create(inv);
      toast.success('POS sale converted to invoice');
      navigate(`/invoices/${created.data?.id || ''}`);
    } catch {
      toast.error('Failed to convert to invoice');
    }
  };

  const clockLabel = clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateLabel = clock.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  const hasHeldSale = Boolean(sessionStorage.getItem(HOLD_KEY));
  const cartQuantity = cart.reduce((total, item) => total + item.quantity, 0);

  const showCheckout = !mobile || mobilePane === 'checkout';
  const quantityPad = (
    <POSQuantityPad selection={quantitySelection} value={quantityDraft} onChange={changeQuantityDraft}
      onAdd={addSelectedQuantity} inputRef={quantityInputRef} disabled={!registerOpen || checkingOut} error={quantityError} mobile={mobile} />
  );
  const sheetHeight = viewport ? `${Math.max(0, viewport.height - 12)}px` : '96dvh';
  const renderSalePanel = (panel) => mobile ? (
    <Dialog open={mobilePane !== null} onOpenChange={(open) => {
      if (!open && !checkingOut) setMobilePane(null);
    }}>
      <DialogPortal>
        <DialogOverlay className="z-[64] bg-black/55" />
        <DialogSurface asChild aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            sheetHeadingRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const previous = sheetReturnFocusRef.current;
            (previous?.isConnected ? previous : cartButtonRef.current)?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => {
            if (customerListOpen) {
              event.preventDefault();
              setCustomerListOpen(false);
            }
          }}>
          {panel}
        </DialogSurface>
      </DialogPortal>
    </Dialog>
  ) : panel;

  return (
    <div className="erp-pos flex h-full min-h-0 flex-col bg-background text-ink"
      style={mobile && viewport ? { maxHeight: `calc(${viewport.height}px - var(--erp-topbar-height))` } : undefined}
      data-testid="pos-page">
      <header className="erp-page-banner erp-page-banner--compact shrink-0 text-white" data-testid="pos-toolbar">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-11 shrink-0 gap-1 px-1.5 text-white hover:bg-white/15 hover:text-white lg:h-8"
              onClick={() => navigate('/overview')} data-testid="pos-back" aria-label="Back to Dashboard">
              <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Back</span>
            </Button>
            <div>
              <h1 className="font-display text-base font-bold leading-tight sm:text-xl">Point of sale</h1>
              <p className="hidden text-xs font-medium text-white/70 sm:block">{cashier} · {dateLabel}</p>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 sm:gap-3">
            <div className="hidden items-center gap-1 text-xs text-white/70 md:flex">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />{clockLabel}
            </div>
            <span className="hidden items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold sm:inline-flex">
              <span className={`h-2 w-2 rounded-full ${registerOpen ? 'bg-emerald-400' : 'bg-orange-400'}`} />
              {registerOpen ? 'Register open' : 'Register closed'}
            </span>
            {!registerOpen && (
              <Button size="sm" className="hidden h-9 rounded-lg font-bold sm:inline-flex" onClick={() => setOpenDlg(true)}>
                <Unlock className="h-4 w-4" />Open register
              </Button>
            )}
            <Button type="button" size="sm" variant="outline"
              className="h-11 whitespace-nowrap border-white/40 bg-white/10 px-1.5 text-white hover:bg-white hover:text-ink lg:h-8"
              disabled={stampBusy} onClick={() => stampInputRef.current?.click()} data-testid="pos-stamp-receipt">
              <FileUp className="h-4 w-4" /> {stampBusy ? 'Stamping…' : 'Stamp PDF'}
            </Button>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="icon" variant="ghost" className="h-11 w-11 text-white hover:bg-white/15 hover:text-white lg:hidden"
                  aria-label="More POS actions" data-testid="pos-mobile-actions">
                  <MoreHorizontal className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[min(70dvh,30rem)] w-52 overflow-y-auto">
                <DropdownMenuLabel>{registerOpen ? 'Register open' : 'Register closed'}</DropdownMenuLabel>
                <DropdownMenuItem className="min-h-10" onSelect={newSale}><Plus className="mr-2 h-4 w-4" />New sale</DropdownMenuItem>
                <DropdownMenuItem className="min-h-10" onSelect={hasHeldSale ? restoreHold : holdSale}>
                  <Pause className="mr-2 h-4 w-4" />{hasHeldSale ? 'Resume sale' : 'Hold sale'}
                </DropdownMenuItem>
                {registerOpen ? (
                  <>
                    <DropdownMenuItem className="min-h-10" onSelect={() => openCashDlg('in')}><ArrowDownCircle className="mr-2 h-4 w-4" />Cash in</DropdownMenuItem>
                    <DropdownMenuItem className="min-h-10" onSelect={() => openCashDlg('out')}><ArrowUpCircle className="mr-2 h-4 w-4" />Cash out</DropdownMenuItem>
                    <DropdownMenuItem className="min-h-10" onSelect={() => { setCountedCash(''); setCloseDlg(true); }}>
                      <Lock className="mr-2 h-4 w-4" />Close register
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem className="min-h-10" onSelect={() => setOpenDlg(true)}><Unlock className="mr-2 h-4 w-4" />Open register</DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="min-h-10" disabled={!lastSale} onSelect={() => printReceipt(lastSale)}><Printer className="mr-2 h-4 w-4" />Reprint receipt</DropdownMenuItem>
                <DropdownMenuItem className="min-h-10" disabled={!lastSale} onSelect={convertLastToInvoice}><Quote className="mr-2 h-4 w-4" />Invoice</DropdownMenuItem>
                <DropdownMenuItem className="min-h-10" disabled={!cart.length} onSelect={clearCart}><Trash2 className="mr-2 h-4 w-4" />Clear cart</DropdownMenuItem>
                <DropdownMenuItem className="min-h-10" onSelect={() => navigate('/accounts/pos-statement')}><BookOpen className="mr-2 h-4 w-4" />Statement</DropdownMenuItem>
                <DropdownMenuItem className="min-h-10" onSelect={() => navigate('/pos/settings')}><Settings className="mr-2 h-4 w-4" />Settings</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="hidden items-center gap-1.5 overflow-x-auto border-t border-white/10 px-3 py-1.5 lg:flex">
          <Button variant="ghost" size="sm" className="shrink-0 px-2 font-semibold text-white hover:bg-white/15 hover:text-white" onClick={newSale}>
            <Plus className="h-4 w-4" />New sale
          </Button>
          <Button variant="ghost" size="sm" className="shrink-0 px-2 font-semibold text-white hover:bg-white/15 hover:text-white"
            onClick={hasHeldSale ? restoreHold : holdSale}>
            <Pause className="h-4 w-4" />{hasHeldSale ? 'Resume sale' : 'Hold sale'}
          </Button>
          {registerOpen && (
            <>
              <Button variant="ghost" size="sm" className="shrink-0 px-2 text-white hover:bg-white/15 hover:text-white" onClick={() => openCashDlg('in')} data-testid="pos-cash-in">
                <ArrowDownCircle className="h-4 w-4 text-emerald-300" />Cash in
              </Button>
              <Button variant="ghost" size="sm" className="shrink-0 px-2 text-white hover:bg-white/15 hover:text-white" onClick={() => openCashDlg('out')} data-testid="pos-cash-out">
                <ArrowUpCircle className="h-4 w-4 text-orange-300" />Cash out
              </Button>
              <Button variant="ghost" size="sm" className="shrink-0 px-2 text-white hover:bg-white/15 hover:text-white" onClick={() => { setCountedCash(''); setCloseDlg(true); }}>
                <Lock className="h-4 w-4" />Close register
              </Button>
            </>
          )}
        </div>
        <input ref={stampInputRef} type="file" accept={receiptAcceptAttr()} className="hidden"
          data-testid="pos-stamp-file" onChange={(e) => stampUploadedReceipt(e.target.files?.[0])} />
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(330px,365px)]">
        <section className="relative flex min-h-0 min-w-0 flex-col gap-2 bg-[#f8f4ef] px-3 py-2" aria-labelledby="pos-catalog-heading">
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="pos-catalog-heading" className="font-display text-xl font-bold">Product catalog</h2>
            <div className="relative w-full sm:max-w-md">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-500" aria-hidden="true" />
              <Input
                ref={productSearchRef}
                className="h-11 rounded-lg border-stone-300 bg-white pl-10 text-base lg:h-9 lg:text-sm"
                enterKeyHint="search"
                placeholder={posCfg.barcodeScan !== false ? 'Search products or scan barcode' : 'Search products'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  const code = search.trim();
                  if (!code) return;
                  if (scanBarcodeIntoCart(code)) {
                    e.preventDefault();
                    return;
                  }
                  if (filtered.length === 1) {
                    e.preventDefault();
                    chooseProduct(filtered[0]);
                  }
                }}
                aria-label="Search products or scan barcode"
                autoComplete="off"
                data-testid="pos-search"
              />
            </div>
          </div>
          {!registerOpen && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/80 backdrop-blur-[2px] p-6" data-testid="pos-register-lock">
              <div className="max-w-md w-full rounded-2xl border bg-white p-8 text-center shadow-xl">
                <div className="mx-auto mb-4 h-12 w-12 rounded-2xl flex items-center justify-center text-white" style={{ backgroundColor: accent }}>
                  <Lock className="h-6 w-6" />
                </div>
                <h2 className="text-xl font-black">Register is closed</h2>
                <p className="text-sm text-slate-500 mt-2">Sales start after the cash register is opened — declare the opening float first.</p>
                <Button className="mt-5 text-white" style={{ backgroundColor: accent }} onClick={() => setOpenDlg(true)}>
                  <Unlock className="h-4 w-4 mr-2" />Open register
                </Button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleCategoryDragEnd}>
              <SortableContext items={categories} strategy={horizontalListSortingStrategy}>
                {categories.map((c) => (
                  <SortableCategoryChip
                    key={c}
                    id={c}
                    active={category === c}
                    accent={accent}
                    onSelect={() => setCategory(c)}
                    label={c === 'all' ? (
                      <span className="inline-flex items-center gap-1.5"><LayoutGrid className="h-4 w-4" />All</span>
                    ) : c}
                  />
                ))}
              </SortableContext>
            </DndContext>
            {categoryLayoutCustomized && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 shrink-0 text-xs text-slate-400"
                onClick={resetCategoryLayout}
                data-testid="pos-category-reset-layout"
              >
                <RotateCcw className="h-3 w-3 mr-1" />Reset order
              </Button>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            {!filtered.length ? (
              <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-slate-400 border border-dashed rounded-2xl bg-white">
                <Package className="h-8 w-8 mb-2" />
                <p>{search.trim() ? 'No matching products' : 'No products in this category'}</p>
                <Button size="sm" className="mt-3 text-white" style={{ backgroundColor: accent }} onClick={() => navigate('/warehouse/products?new=1')}>
                  <PackagePlus className="h-4 w-4 mr-1" />Add product
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {filtered.map((p) => {
                  const img = productImageSrc(p);
                  const service = isServiceItem(p);
                  const tracking = tracksInventory(p);
                  const qty = cart.filter((c) => c.productId === p.id).reduce((s, c) => s + c.quantity, 0);
                  const outOfStock = tracking && availableStock(p) <= 0;
                  return (
                    <div
                      key={p.id}
                      className={`min-w-0 overflow-hidden rounded-lg border bg-white text-left transition-shadow hover:border-orange-400 hover:shadow-sm
                        ${quantitySelection?.productId === p.id ? 'border-primary ring-1 ring-primary/40' : 'border-stone-200'}`}
                      data-testid={`pos-product-${p.id}`}
                    >
                      <button
                        type="button"
                        onClick={() => (outOfStock ? toast.error(`POS sale cannot proceed — ${p.name} has 0 stock. Book an order instead.`) : chooseProduct(p))}
                        className="w-full text-left"
                        aria-label={`Select ${p.name}`}
                        aria-pressed={quantitySelection?.productId === p.id}
                        data-testid={`pos-select-product-${p.id}`}
                      >
                        <div className="relative aspect-[16/9] max-h-32 w-full overflow-hidden bg-[#f2ece5]">
                          {img ? (
                            <img src={img} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                          ) : (
                            <div className="absolute inset-0 flex items-center justify-center text-slate-300">
                              {service ? <Wrench className="h-8 w-8" /> : <Package className="h-8 w-8" />}
                            </div>
                          )}
                          {tracking ? (
                            <span className="absolute top-2 right-2 min-w-[1.5rem] h-6 px-1.5 rounded-md text-white text-xs font-black flex items-center justify-center" style={{ backgroundColor: outOfStock ? '#b91c1c' : accent }}>
                              {Number(p.stock ?? 0) || 0}
                            </span>
                          ) : null}
                          {outOfStock ? (
                            <span className="absolute inset-x-2 bottom-2 rounded-md bg-white/90 text-[11px] font-bold text-rose-700 px-1.5 py-1 text-center">
                              Out of stock — book as Order
                            </span>
                          ) : null}
                        </div>
                        <div className="px-2.5 pt-1.5">
                          <p className="line-clamp-2 min-h-8 text-[13px] font-semibold leading-tight">{p.name}</p>
                          <p className="text-sm font-bold" style={{ color: accent }}>{formatCurrency(p.rate || p.basePrice || p.effectivePrice)}</p>
                        </div>
                      </button>
                      <div className="px-2 pb-2 pt-2">
                        {outOfStock ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="h-11 w-full rounded-xl font-bold lg:h-9"
                            onClick={() => navigate('/orders/new')}
                          >
                            Book order
                          </Button>
                        ) : qty > 0 ? (
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              className="h-11 w-11 shrink-0 font-black lg:h-9 lg:w-9"
                              onClick={() => updateQty(p.id, -1)}
                              data-testid={`pos-qty-minus-${p.id}`}
                            >
                              <Minus className="h-4 w-4" />
                            </Button>
                            <span className="flex-1 text-center text-base font-black" data-testid={`pos-qty-${p.id}`}>{qty}</span>
                            <Button
                              type="button"
                              size="icon"
                              className="h-11 w-11 shrink-0 text-white lg:h-9 lg:w-9"
                              style={{ backgroundColor: accent }}
                              onClick={() => chooseProduct(p, null, true)}
                              data-testid={`pos-qty-plus-${p.id}`}
                            >
                              <Plus className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            className="h-11 w-full rounded-xl font-bold text-white lg:h-9"
                            style={{ backgroundColor: accent }}
                            onClick={() => chooseProduct(p, null, true)}
                            data-testid={`pos-qty-add-${p.id}`}
                          >
                            <Plus className="h-4 w-4" />Add 1
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {renderSalePanel(
          <aside
            className={mobile
              ? `fixed inset-x-0 z-[65] mx-auto flex w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl ${showCheckout ? 'h-[min(46rem,96dvh)]' : ''}`
              : 'relative flex h-full min-h-0 min-w-0 flex-col overflow-y-auto border-l border-stone-200 bg-white'}
            style={mobile ? { bottom: viewport?.bottom ?? 0, maxHeight: sheetHeight } : undefined}
            data-testid="pos-sale-panel"
            aria-labelledby={mobile ? undefined : 'pos-desktop-sale-heading'}
          >
            {mobile && (
              <div className="flex shrink-0 items-center gap-2 border-b border-stone-200 px-3 py-2">
                <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0" disabled={checkingOut}
                  onClick={() => setMobilePane(null)} aria-label="Close cart">
                  <X className="h-5 w-5" />
                </Button>
                <DialogTitle ref={sheetHeadingRef} tabIndex={-1} className="min-w-0 flex-1 font-display text-lg font-bold outline-none">
                  {showCheckout ? 'Cart & checkout' : 'Product quantity'}
                </DialogTitle>
                {showCheckout ? quantitySelection && (
                  <Button type="button" variant="outline" className="h-11 shrink-0" onClick={() => setMobilePane('quantity')}>Quantity</Button>
                ) : (
                  <Button type="button" variant="outline" className="h-11 shrink-0" onClick={() => setMobilePane('checkout')}>Cart{cartQuantity > 0 ? ` (${cartQuantity})` : ''}</Button>
                )}
              </div>
            )}
            {showCheckout ? (
              <>
                <div className="shrink-0 border-b border-stone-200 px-3 py-2">
                  <div className="mb-1.5 flex items-center justify-between gap-1">
                    <h2 id="pos-desktop-sale-heading" className="font-display text-base font-bold">{mobile ? 'Customer' : 'Current sale'}</h2>
                    <Button size="sm" variant="ghost" className="h-9 px-1.5 lg:h-7" onClick={() => window.open(`${window.location.origin}/customers?new=1`, '_blank')}>
                      <UserPlus className="h-3.5 w-3.5" />New customer
                    </Button>
                  </div>
                  <div className="relative" onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setCustomerListOpen(false);
                  }}>
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-stone-500" aria-hidden="true" />
                    <Input
                      className="h-11 pl-8 text-base lg:h-9 lg:text-sm"
                      placeholder="Search customer name or phone"
                      value={customerQuery}
                      role="combobox"
                      aria-label="Search customer"
                      aria-expanded={customerListOpen}
                      aria-autocomplete="list"
                      aria-controls={customerListOpen ? 'pos-customer-options' : undefined}
                      aria-activedescendant={customerListOpen && filteredCustomers[activeCustomerIndex]
                        ? `pos-customer-option-${activeCustomerIndex}` : undefined}
                      autoComplete="off"
                      data-testid="pos-customer-select"
                      onFocus={() => setCustomerListOpen(true)}
                      onChange={(event) => {
                        setCustomerQuery(event.target.value);
                        setActiveCustomerIndex(-1);
                        setCustomerListOpen(true);
                      }}
                      onKeyDown={handleCustomerKeys}
                    />
                    {customerListOpen && (
                      <div id="pos-customer-options" role="listbox" aria-label="Customers"
                        className="absolute z-40 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border bg-white shadow-lg">
                        {filteredCustomers.map((customer, index) => (
                          <button key={customer.id} type="button" tabIndex={-1} role="option"
                            id={`pos-customer-option-${index}`} aria-selected={index === activeCustomerIndex}
                            className={`w-full border-b px-2.5 py-1.5 text-left text-sm last:border-0 hover:bg-orange-50
                              ${index === activeCustomerIndex ? 'bg-orange-50' : ''}`}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => selectCustomer(customer)}>
                            <span className="font-medium">{customer.name || 'Customer'}</span>
                            {customer.phone && <span className="text-stone-600"> · {customer.phone}</span>}
                          </button>
                        ))}
                        {!filteredCustomers.length && <p className="px-2.5 py-2 text-xs text-stone-600">No matching customers</p>}
                      </div>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-stone-600" data-testid="pos-selected-customer">
                    <span className="font-semibold">{selectedCustomer?.name || 'Walk-in'}</span>
                    {selectedCustomer?.phone && <span> · {selectedCustomer.phone}</span>}
                  </p>
                </div>
                {!mobile && quantityPad}
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
                  <div className="max-h-40 shrink-0 lg:max-h-32 space-y-1.5 overflow-y-auto border-b border-stone-200 px-3 py-2">
                    <h3 className="mb-1 text-sm font-semibold">Cart <span className="text-xs font-medium text-stone-600">· {cartQuantity} {cartQuantity === 1 ? 'item' : 'items'}</span></h3>
                    {!cart.length ? (
                      <p className="text-xs text-stone-600">Cart is empty</p>
                    ) : (
                      <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleCartDragEnd}>
                        <SortableContext items={cart.map((item) => lineKeyOf(item))} strategy={verticalListSortingStrategy}>
                          {cart.map((item, i) => (
                            <SortableCartLine key={lineKeyOf(item)} id={lineKeyOf(item)} index={i} item={item}>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start gap-2">
                                  {item.image ? (
                                    <img src={item.image} alt="" className="h-8 w-8 shrink-0 rounded-md bg-stone-100 object-cover" />
                                  ) : (
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-stone-100">
                                      <Package className="h-4 w-4 text-slate-400" />
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <p className="font-semibold leading-snug text-sm">{item.name}</p>
                                    {item.variationName ? <p className="text-[11px] text-slate-500">{item.variationName}</p> : null}
                                    <p className="text-[11px] text-slate-500">{formatCurrency(item.rate)} each</p>
                                  </div>
                                  <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => removeCartLine(item)}>
                                    <Trash2 className="h-3.5 w-3.5 text-red-500" />
                                  </Button>
                                </div>
                                <div className="mt-1 flex items-center gap-1.5">
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="outline"
                                    className="h-8 w-8 shrink-0 font-bold"
                                    onClick={() => updateQty(item, -1)}
                                    data-testid={`pos-cart-minus-${item.productId}`}
                                  >
                                    <Minus className="h-4 w-4" />
                                  </Button>
                                  <Input
                                    type="number"
                                    min="1"
                                    value={item.quantity}
                                    onChange={(e) => setQtyManual(item, e.target.value)}
                                    className="h-8 w-14 px-1 text-center text-sm font-bold"
                                    data-testid={`pos-cart-qty-${item.productId}`}
                                  />
                                  <Button
                                    type="button"
                                    size="icon"
                                    className="h-8 w-8 shrink-0 text-white"
                                    style={{ backgroundColor: accent }}
                                    onClick={() => updateQty(item, 1)}
                                    data-testid={`pos-cart-plus-${item.productId}`}
                                  >
                                    <Plus className="h-4 w-4" />
                                  </Button>
                                  <span className="ml-auto text-sm font-black" style={{ color: accent }}>{formatCurrency(item.quantity * item.rate)}</span>
                                </div>
                              </div>
                            </SortableCartLine>
                          ))}
                        </SortableContext>
                      </DndContext>
                    )}
                  </div>

                  <section className="min-h-24 flex-1 space-y-2 overflow-y-auto px-3 py-2" aria-label="Payment details" data-testid="pos-tender-glass">
                    <h3 className="text-sm font-semibold">Payment</h3>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { key: 'Cash', icon: Banknote, label: 'Cash' },
                        { key: 'Card', icon: CreditCard, label: 'Card' },
                        { key: 'Bank Transfer', icon: Building2, label: 'Bank' },
                      ].map((m) => (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => setPaymentMethod(m.key)}
                          aria-pressed={paymentMethod === m.key}
                          className={`flex h-10 items-center justify-center gap-1 rounded-lg border text-xs font-semibold focus-visible:ring-2 focus-visible:ring-primary ${paymentMethod === m.key ? 'border-transparent text-white' : 'border-stone-200 bg-white text-stone-700'}`}
                          style={paymentMethod === m.key ? { backgroundColor: accent } : undefined}
                        >
                          <m.icon className="h-3.5 w-3.5" />{m.label}
                        </button>
                      ))}
                    </div>

                    <div>
                      <Label htmlFor="pos-tender-amount" className="text-[11px] text-slate-500">Customer paid</Label>
                      <Input
                        id="pos-tender-amount"
                        inputMode="decimal"
                        type="number"
                        min="0"
                        value={receivedAmount}
                        onChange={(e) => setReceivedAmount(e.target.value)}
                        className="h-10 bg-white text-base font-bold lg:h-8 lg:text-sm"
                        placeholder={String(payable || 0)}
                        data-testid="pos-received"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button type="button" size="sm" variant="outline" className="h-9 bg-white/70 px-2 text-xs lg:h-7 lg:text-[11px]" onClick={() => setTender(payable)}>
                        Exact
                      </Button>
                      {[500, 1000, 5000, 10000].map((n) => (
                        <Button key={n} type="button" size="sm" variant="outline" className="h-9 bg-white/70 px-2 text-xs lg:h-7 lg:text-[11px]" onClick={() => setTender(n)}>
                          {n >= 1000 ? `${n / 1000}k` : n}
                        </Button>
                      ))}
                      <Button type="button" size="sm" variant="outline" className="h-9 bg-white/70 px-2 text-xs lg:h-7 lg:text-[11px]" onClick={() => addTender(100)}>
                        +100
                      </Button>
                    </div>

                    <details className="rounded-md border border-stone-200 bg-[#fbf8f4]">
                      <summary className="flex cursor-pointer list-none items-center justify-between px-2 py-1.5 text-xs font-semibold">
                        Discount and tax <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </summary>
                      <div className="space-y-2 border-t border-stone-200 px-2 py-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <Label htmlFor="pos-discount" className="text-[11px] text-slate-500">Discount</Label>
                            <div className="flex gap-1 mt-1">
                              <Button size="sm" variant={discountType === 'amount' ? 'default' : 'outline'} className={`h-8 ${discountType === 'amount' ? 'text-white' : ''}`} style={discountType === 'amount' ? { backgroundColor: accent } : undefined} onClick={() => setDiscountType('amount')}>Rs</Button>
                              <Button size="sm" variant={discountType === 'percent' ? 'default' : 'outline'} className={`h-8 ${discountType === 'percent' ? 'text-white' : ''}`} style={discountType === 'percent' ? { backgroundColor: accent } : undefined} onClick={() => setDiscountType('percent')}>%</Button>
                              <Input id="pos-discount" type="number" min="0" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} className="h-8" placeholder="0" />
                            </div>
                          </div>
                          <div>
                            <Label htmlFor="pos-tax" className="text-[11px] text-slate-500">Tax %</Label>
                            <Input id="pos-tax" type="number" min="0" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} className="h-8 mt-1" placeholder="0" />
                          </div>
                        </div>
                        <div className="space-y-1 text-sm">
                          <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{formatCurrency(subtotal)}</span></div>
                          <div className="flex justify-between text-slate-500"><span>Discount</span><span>-{formatCurrency(discountAmount)}</span></div>
                          <div className="flex justify-between text-slate-500"><span>Tax</span><span>{formatCurrency(taxAmount)}</span></div>
                        </div>
                      </div>
                    </details>
                    <details className="rounded-md border border-stone-200 bg-[#fbf8f4]">
                      <summary className="flex cursor-pointer list-none items-center justify-between px-2 py-1.5 text-xs font-semibold">
                        Receipt options <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </summary>
                      <div className="space-y-2 border-t border-stone-200 px-2 py-2">
                        <Input className="h-8 bg-white/80" placeholder="WhatsApp number" value={waPhone} onChange={(e) => setWaPhone(e.target.value)} />
                        <div className="grid grid-cols-2 gap-1.5">
                          <Button
                            variant="outline"
                            className="h-9 rounded-xl font-semibold bg-white/70"
                            disabled={!lastSale}
                            onClick={() => printReceipt(lastSale)}
                            data-testid="pos-reprint-cart"
                          >
                            <RotateCcw className="h-4 w-4 mr-1" />Reprint
                          </Button>
                          <Button
                            variant="outline"
                            className="h-9 rounded-xl font-semibold bg-white/70"
                            disabled={!lastSale}
                            onClick={() => lastSale && sendPosWhatsApp(lastSale)}
                          >
                            <WhatsAppIcon className="h-3.5 w-3.5 mr-1" />WhatsApp
                          </Button>
                        </div>
                      </div>
                    </details>
                    {lastSale ? (
                      <div
                        className="rounded-xl px-3 py-2 text-[11px] leading-snug"
                        data-testid="pos-last-change"
                        style={{
                          background: 'linear-gradient(180deg, rgba(16,185,129,0.12), rgba(255,255,255,0.5))',
                          border: '1px solid rgba(16,185,129,0.2)',
                          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.8)',
                        }}
                      >
                        <p className="font-bold text-emerald-800 inline-flex items-center gap-1">
                          <Coins className="h-3 w-3" />Last sale {lastSale.orderId || ''}
                        </p>
                        <p className="text-slate-600">
                          Paid {formatCurrency(lastSale.receivedAmount ?? lastSale.totalAmount)} · bill {formatCurrency(lastSale.totalAmount)}
                          {' · '}
                          <span className="font-black text-emerald-800 inline-flex items-center gap-0.5">
                            <ArrowDownLeft className="h-3 w-3" />
                            change {formatCurrency(lastSale.changeBack ?? 0)}
                          </span>
                        </p>
                      </div>
                    ) : null}
                  </section>
                </div>
                <div className="sticky bottom-0 z-10 shrink-0 space-y-1.5 border-t border-stone-200 bg-white px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#241e1a] px-2.5 py-1.5 text-white" data-testid="pos-pay-breakdown">
                    <div>
                      <p className="text-xs text-white/70">Payable</p>
                      <p className="break-words text-sm font-bold text-orange-300" data-testid="pos-payable">{formatCurrency(payable)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-white/70">Paid</p>
                      <p className="break-words text-sm font-bold" data-testid="pos-paid">{formatCurrency(cashReceived)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-white/70">{isShortPay ? 'Due left' : 'Change'}</p>
                      <p className={`break-words text-sm font-bold ${isShortPay ? 'text-rose-300' : 'text-emerald-300'}`} data-testid="pos-change">
                        {formatCurrency(isShortPay ? dueLeft : changeBack)}
                      </p>
                    </div>
                  </div>
                  <Button
                    className="h-12 w-full rounded-lg text-sm font-bold text-white lg:h-9"
                    style={{ backgroundColor: accent }}
                    disabled={checkingOut || !cart.length || !registerOpen}
                    onClick={checkout}
                    data-testid="pos-checkout"
                  >
                    <Printer className="h-4 w-4" />
                    {checkingOut ? 'Processing…' : `Complete sale · ${formatCurrency(payable)}`}
                  </Button>
                </div>
              </>
            ) : (
              <div className="min-h-0 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
                {quantityPad}
              </div>
            )}
          </aside>
        )}
      </div>

      <footer className="hidden shrink-0 items-center gap-2 border-t border-stone-200 bg-white px-3 py-2 lg:flex">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          <Button variant="ghost" size="sm" className="shrink-0" disabled={!lastSale} onClick={() => printReceipt(lastSale)} data-testid="pos-reprint-footer">
            <Printer className="h-4 w-4" />Reprint
          </Button>
          <Button variant="ghost" size="sm" className="shrink-0" disabled={!lastSale} onClick={convertLastToInvoice}>
            <Quote className="h-4 w-4" />Invoice
          </Button>
          <Button variant="ghost" size="sm" className="shrink-0" onClick={clearCart}>
            <Trash2 className="h-4 w-4" />Clear cart
          </Button>
          <Button variant="ghost" size="sm" className="shrink-0" onClick={() => navigate('/accounts/pos-statement')}>
            <BookOpen className="h-4 w-4" />Statement
          </Button>
          <Button variant="ghost" size="sm" className="shrink-0" onClick={() => navigate('/pos/settings')}>
            <Settings className="h-4 w-4" />Settings
          </Button>
        </div>
      </footer>
      <footer className="flex shrink-0 items-center gap-2 border-t border-stone-200 bg-white px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden"
        aria-label="Mobile cart" data-testid="pos-mobile-dock">
        <div className="min-w-0 flex-1 leading-tight">
          <p className="text-xs font-semibold text-stone-600">{cartQuantity} {cartQuantity === 1 ? 'item' : 'items'}</p>
          <p className="break-words text-base font-bold text-ink" data-testid="pos-mobile-total">{formatCurrency(payable)}</p>
        </div>
        <Button ref={cartButtonRef} className="h-12 shrink-0 rounded-lg px-3 font-bold"
          onClick={() => {
            sheetReturnFocusRef.current = cartButtonRef.current;
            setMobilePane('checkout');
          }}
          aria-haspopup="dialog" data-testid="pos-open-cart">
          <ShoppingCart className="h-5 w-5" />View cart
        </Button>
      </footer>

      <Dialog open={openDlg} onOpenChange={setOpenDlg}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Open cash register</DialogTitle>
            <DialogDescription>
              Declare opening float before the first sale. Drawer cash is reconcilable at close (Z-report).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Opening float (cash in drawer)</Label>
              <Input type="number" min="0" value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} />
            </div>
            <div>
              <Label>Note (optional)</Label>
              <Input value={regNote} onChange={(e) => setRegNote(e.target.value)} placeholder="Till 1 · morning shift" />
            </div>
            <p className="text-xs text-slate-500">Cashier: {cashier}</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenDlg(false)}>Cancel</Button>
            <Button className="text-white" style={{ backgroundColor: accent }} disabled={regBusy} onClick={openShift}>
              <Unlock className="h-4 w-4 mr-1" />{regBusy ? 'Opening…' : 'Open register'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={closeDlg} onOpenChange={setCloseDlg}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Close register — Z-report</DialogTitle>
            <DialogDescription>
              Count drawer cash. Expected = opening float + cash sales this shift.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p>Opening float: <strong>{formatCurrency(register.current?.openingFloat)}</strong></p>
            <p>Cash sales: <strong>{formatCurrency(register.totals?.cashSales)}</strong></p>
            <p>Cash in: <strong className="text-emerald-700">{formatCurrency(register.cashMovements?.cashIn)}</strong></p>
            <p>Cash out: <strong className="text-rose-600">{formatCurrency(register.cashMovements?.cashOut)}</strong></p>
            <p>Expected cash: <strong>{formatCurrency(
              Number(register.current?.openingFloat || 0)
              + Number(register.totals?.cashSales || 0)
              + Number(register.cashMovements?.net || 0)
            )}</strong></p>
            <div>
              <Label>Counted cash in drawer</Label>
              <Input type="number" min="0" value={countedCash} onChange={(e) => setCountedCash(e.target.value)} />
            </div>
            <div>
              <Label>Close note</Label>
              <Input value={regNote} onChange={(e) => setRegNote(e.target.value)} />
            </div>
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" checked={confirmedClose} onChange={(e) => setConfirmedClose(e.target.checked)} />
              I confirm the counted cash is accurate and I accept any variance on this Z-report.
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseDlg(false)}>Cancel</Button>
            <Button className="text-white bg-slate-900" disabled={regBusy} onClick={closeShift}>
              <Lock className="h-4 w-4 mr-1" />{regBusy ? 'Closing…' : 'Post Z-report & close'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!cashDlg} onOpenChange={(open) => { if (!open) setCashDlg(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{cashDlg === 'in' ? 'Cash in' : 'Cash out'}</DialogTitle>
            <DialogDescription>
              {cashDlg === 'in'
                ? 'Add cash into the drawer (e.g. float top-up). Recorded against this register and reflected in the closing report.'
                : 'Remove cash from the drawer (e.g. courier/expense payout). Recorded against this register and reflected in the closing report.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Amount</Label>
              <Input type="number" min="0" value={cashAmount} onChange={(e) => setCashAmount(e.target.value)} autoFocus />
            </div>
            <div>
              <Label>Reason</Label>
              <Input value={cashReason} onChange={(e) => setCashReason(e.target.value)} placeholder={cashDlg === 'in' ? 'e.g. Float top-up' : 'e.g. Courier payment'} />
            </div>
            <div>
              <Label>Detailed note (optional)</Label>
              <Input value={cashNote} onChange={(e) => setCashNote(e.target.value)} />
            </div>
            <p className="text-xs text-slate-500">Recorded by {cashier} · {new Date().toLocaleString()}</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCashDlg(null)}>Cancel</Button>
            <Button
              className="text-white"
              style={{ backgroundColor: cashDlg === 'in' ? '#059669' : '#e11d48' }}
              disabled={cashBusy}
              onClick={submitCashMovement}
            >
              {cashDlg === 'in' ? <ArrowDownCircle className="h-4 w-4 mr-1" /> : <ArrowUpCircle className="h-4 w-4 mr-1" />}
              {cashBusy ? 'Saving…' : cashDlg === 'in' ? 'Add cash in' : 'Record cash out'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!varPick} onOpenChange={(open) => { if (!open) setVarPick(null); }}>
        <DialogContent className="max-w-md" onCloseAutoFocus={(event) => {
          if (!mobile && quantitySelection) {
            event.preventDefault();
            quantityInputRef.current?.focus();
          }
        }}>
          <DialogHeader>
            <DialogTitle>Choose variation</DialogTitle>
            <DialogDescription>{varPick?.product.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(varPick?.product.variations || []).map((v) => (
              <Button
                key={v.id}
                type="button"
                variant="outline"
                className="w-full justify-between"
                onClick={() => chooseProduct(varPick.product, v, varPick.quickAdd)}
              >
                <span>{v.name || [v.size, v.color, v.material].filter(Boolean).join(' / ') || 'Variation'}</span>
                <span>{v.price ? formatCurrency(v.price) : 'Base price'}</span>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default POS;
