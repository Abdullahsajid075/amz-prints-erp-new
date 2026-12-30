import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import CardMenu from '@/components/shared/CardMenu';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { productsAPI, settingsAPI } from '@/services/api';
import { formatCurrency } from '@/utils/helpers';
import { pinFirst, sortBy } from '@/utils/sortBy';
import { textMatchesWords, wholeWordsFirst } from '@/utils/productSearch';
import FilterToggle from '@/components/shared/FilterToggle';
import SortBar from '@/components/shared/SortBar';
import PageHeader from '@/components/shared/PageHeader';
import { clearGasCache } from '@/services/gasClient';
import { productImageSrc, productImagesList, productMediaKind } from '@/utils/productImage';
import {
  Plus, Search, Edit, Trash2, Package, Wrench, Boxes, Globe, RefreshCw, EyeOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { DEFAULT_PRODUCT_CATEGORIES, DEFAULT_PRODUCT_MATERIALS, mergeInventorySettings } from '@/utils/moduleSettings';
import { isServiceItem, tracksInventory } from '@/utils/inventoryTrack';
import useInventoryMode from '@/hooks/useInventoryMode';
import { groupsForSave, groupsProblem } from '@/utils/productOptions';
import { useAuth } from '@/context/AuthContext';
import { priceProblem, purchasePrice, sellingPrice } from '@/utils/productPrices';
import ProductForm from './ProductForm';

const PRODUCT_SORT_OPTS = [
  { value: 'name', label: 'Name' },
  { value: 'basePrice', label: 'Price' },
  { value: 'stock', label: 'Stock' },
  { value: 'category', label: 'Category' },
];

const PRODUCT_CATEGORIES = DEFAULT_PRODUCT_CATEGORIES;
const MATERIALS = DEFAULT_PRODUCT_MATERIALS;

const emptyProduct = {
  name: '',
  category: '',
  productType: 'Product',
  description: '',
  fullDescription: '',
  basePrice: 0,
  salePrice: '',
  costPrice: '',
  costQuantity: 1,
  unit: 'per piece',
  material: '',
  size: '',
  minQuantity: 1,
  stock: 0,
  trackInventory: true,
  image: '',
  images: [],
  mediaLinks: [],
  active: true,
  showOnWebsite: true,
  showOnTop: false,
  optionGroups: [],
};

function isCatalogReady(product) {
  const imgs = productImagesList(product);
  const desc = String(product?.description || product?.fullDescription || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return imgs.length > 0 && desc.length >= 3;
}

const shownPrice = sellingPrice;
const PAGE = 60;

const Products = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState([]);
  const { hasFullAccess: isAdmin } = useAuth();
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'name', dir: 'asc' });
  const [categoryFilter, setCategoryFilter] = useState(undefined);
  const [typeFilter, setTypeFilter] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [formData, setFormData] = useState(emptyProduct);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [filling, setFilling] = useState(false);
  const [catalogOptions, setCatalogOptions] = useState({
    categories: PRODUCT_CATEGORIES,
    materials: MATERIALS,
  });
  const { active: allowManualStock } = useInventoryMode();

  const isService = String(formData.productType || '').toLowerCase() === 'service';

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      clearGasCache();
      const response = await productsAPI.getAll();
      const list = (response.data || []).map((p) => ({
        ...p,
        basePrice: p.basePrice ?? p.rate ?? 0,
        images: productImagesList(p),
        image: productImageSrc(p),
        stock: Number(p.stock ?? 0) || 0,
        trackInventory: tracksInventory(p),
      }));
      setProducts(list);
    } catch (error) {
      console.error('Error fetching products:', error);
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    settingsAPI.get().then((res) => {
      const inv = mergeInventorySettings(res.data || {});
      setCatalogOptions({
        categories: inv.categories.length ? inv.categories : PRODUCT_CATEGORIES,
        materials: inv.materials.length ? inv.materials : MATERIALS,
      });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const filteredProducts = products.filter((p) => {
    const matchSearch = textMatchesWords(p.name, search);
    const matchCategory = !categoryFilter || p.category === categoryFilter;
    const productType = p.productType || 'Product';
    const matchType = typeFilter === 'all' || (typeFilter === 'prices' ? priceProblem(p) : productType === typeFilter);
    return matchSearch && matchCategory && matchType;
  });

  const toCheck = useMemo(() => products.filter(priceProblem).length, [products]);

  const sorted = useMemo(() => {
    const rows = sortBy(filteredProducts, sort, {
      name: (p) => p.name || '',
      basePrice: (p) => shownPrice(p),
      rate: shownPrice,
      stock: (p) => Number(p.stock ?? 0) || 0,
      category: (p) => p.category || '',
    });
    // Hundreds of cards are named by their number. A to Z, they come after the other products.
    const listed = sort.field === 'name' && sort.dir === 'asc' ? pinFirst(rows, (p) => (/^\d/.test(p.name || '') ? 0 : 1)) : rows;
    return wholeWordsFirst(listed, search);
  }, [filteredProducts, sort, search]);

  useEffect(() => { setShown(PAGE); }, [search, sort, categoryFilter, typeFilter]);

  // Categories saved on products but missing in the settings can be filtered and kept too.
  const catalogLists = useMemo(() => ({
    ...catalogOptions,
    categories: [...new Set([...catalogOptions.categories, ...products.map((p) => String(p.category || '').trim()).filter(Boolean)])],
  }), [catalogOptions, products]);

  const openCreateDialog = useCallback(() => {
    setEditingProduct(null);
    setFormData(emptyProduct);
    setDialogOpen(true);
  }, []);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreateDialog();
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, openCreateDialog]);

  const openEditDialog = (product) => {
    setEditingProduct(product);
    setFormData({
      ...emptyProduct,
      ...product,
      basePrice: product.basePrice ?? product.rate ?? 0,
      salePrice: product.salePrice > 0 ? product.salePrice : '',
      costPrice: product.costPrice > 0 ? product.costPrice : '',
      // Products added from an order or a purchase have no minimum, and 0 would stop the form from saving.
      minQuantity: Math.max(1, Number(product.minQuantity) || 1),
      productType: product.productType || 'Product',
      description: product.description || '',
      fullDescription: product.fullDescription || '',
      stock: Number(product.stock ?? 0) || 0,
      trackInventory: tracksInventory(product),
      mediaLinks: productImagesList(product).filter((src) => /^https?:\/\//i.test(src)),
      images: productImagesList(product),
      image: productImageSrc(product),
      showOnWebsite: isCatalogReady(product) && product.showOnWebsite !== false,
      showOnTop: !!product.showOnTop,
      optionGroups: product.optionGroups || [],
    });
    setDialogOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const problem = groupsProblem(formData.optionGroups);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const service = String(formData.productType || '').toLowerCase() === 'service';
      const optionGroups = groupsForSave(formData.optionGroups);
      const costPrice = Math.max(0, Number(((Number(formData.costPrice) || 0) / (service ? 1 : Number(formData.costQuantity) || 1)).toFixed(4)));
      // A purchase may have arrived since this form was opened, so an untouched purchase price is not sent.
      const cost = !isAdmin || (editingProduct && costPrice === purchasePrice(editingProduct)) ? {} : { costPrice };
      const salePrice = Number(formData.salePrice) > 0 ? Number(formData.salePrice) : 0;
      const links = [...new Set((formData.mediaLinks || []).map((link) => link.trim()).filter(Boolean))];
      const validLink = (link) => {
        try {
          const url = new URL(link);
          return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && link.length <= 4096;
        } catch {
          return false;
        }
      };
      if (links.some((link) => !validLink(link))) {
        toast.error('Enter valid HTTP or HTTPS media links.');
        return;
      }
      const previous = productImagesList(editingProduct);
      const previousLinks = previous.filter(validLink);
      const replaceMedia = JSON.stringify(links) !== JSON.stringify(previousLinks);
      const replacing = replaceMedia && links.length > 0 && previous.some((src) => /^data:image\//i.test(src));
      if (replacing && !window.confirm('Replace this product’s uploaded images with the saved media links? The previous uploads will be permanently removed from the ERP product.')) return;
      const images = replaceMedia ? links : previous;
      const ready = isCatalogReady({ ...formData, images });
      const showOnWebsite = ready && formData.showOnWebsite !== false;
      if (!ready) {
        toast.message('Hidden from website — media and description are both required');
      } else if (!showOnWebsite) {
        toast.message('Hidden from website — Show on website is Off');
      }
      const payload = service
        ? {
            name: formData.name,
            productType: 'Service',
            category: formData.category || 'Services',
            description: formData.description || '',
            fullDescription: formData.fullDescription || '',
            basePrice: Number(formData.basePrice) || 0,
            rate: Number(formData.basePrice) || 0,
            salePrice,
            unit: 'service',
            material: '',
            size: '',
            minQuantity: 1,
            stock: 0,
            trackInventory: false,
            images,
            replaceMedia,
            active: formData.active !== false,
            status: formData.active === false ? 'Inactive' : 'Active',
            showOnWebsite,
            showOnTop: showOnWebsite && !!formData.showOnTop,
            optionGroups,
            ...cost,
          }
        : {
            name: formData.name,
            category: formData.category || '',
            productType: formData.productType || 'Product',
            description: formData.description || '',
            fullDescription: formData.fullDescription || '',
            basePrice: Number(formData.basePrice) || 0,
            rate: Number(formData.basePrice) || 0,
            salePrice,
            unit: formData.unit || 'per piece',
            material: formData.material || '',
            size: formData.size || '',
            minQuantity: formData.minQuantity || 1,
            // A sale may have changed the stock since this form was opened, so an untouched quantity is not sent.
            ...(allowManualStock && (!editingProduct || Number(formData.stock) !== Number(editingProduct.stock))
              ? { stock: Math.max(0, Number(formData.stock) || 0) } : {}),
            trackInventory: formData.trackInventory !== false,
            images,
            replaceMedia,
            active: formData.active !== false,
            status: formData.active === false ? 'Inactive' : 'Active',
            showOnWebsite,
            showOnTop: showOnWebsite && !!formData.showOnTop,
            optionGroups,
            ...cost,
          };
      const save = (body) => (editingProduct
        ? productsAPI.update(editingProduct.id, body)
        : productsAPI.create(body));
      const { data: saved } = await save(payload);
      toast.success(editingProduct
        ? (service ? 'Service updated' : 'Product updated')
        : (service ? 'Service created' : 'Product created'));
      const { orders = 0, invoices = 0, failed } = saved?.renamed || {};
      if (orders || invoices) toast.message(`New name written on ${orders} order(s) and ${invoices} invoice(s)`);
      if (failed) toast.error('The product was saved, but some orders still show its old name. Save the old name again, then the new one.', { duration: 10000 });
      try {
        const pub = await productsAPI.publishWebsite();
        const n = Number(pub?.data?.published || pub?.data?.count || 0);
        if (ready) toast.message(`Website catalog updated${n ? ` · ${n} ready item(s)` : ''}`);
      } catch {
        /* save already succeeded */
      }
      clearGasCache();
      setDialogOpen(false);
      fetchProducts();
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || 'Save failed';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const setWebsiteVisibility = async (product, visible) => {
    if (visible && !isCatalogReady(product)) {
      toast.error('Add an HD image and description first');
      return;
    }
    try {
      await productsAPI.update(product.id, { showOnWebsite: !!visible, showOnTop: visible ? !!product.showOnTop : false });
      try { await productsAPI.publishWebsite(); } catch { /* listing refresh is enough */ }
      clearGasCache();
      toast.success(visible ? `${product.name} shown on website` : `${product.name} hidden from website`);
      fetchProducts();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Website visibility update failed');
    }
  };

  const fillPurchasePrices = async () => {
    setFilling(true);
    try {
      const { data } = await productsAPI.fillPurchasePrices();
      if (data.filled) toast.success(`Purchase price filled for ${data.filled} product(s)`);
      else toast.message('No received purchase has a price for the products that are missing one.');
      fetchProducts();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not fill purchase prices');
    } finally {
      setFilling(false);
    }
  };

  const handleDelete = async (product) => {
    if (!window.confirm(`Delete "${product.name}"?`)) return;
    try {
      await productsAPI.delete(product.id);
      try { await productsAPI.publishWebsite(); } catch { /* listing refresh is enough */ }
      toast.success('Deleted');
      fetchProducts();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Delete failed');
    }
  };

  return (
    <div className="erp-page space-y-4" data-testid="products-page">
      <PageHeader
        eyebrow="Operations"
        title="Products"
        subtitle="Catalog with photos · on-hand quantity from purchases only"
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="h-9 rounded-xl">
              <Link to="/warehouse/inventory/settings">Categories & materials</Link>
            </Button>
            <Button
              variant="outline"
              className="h-9 rounded-xl"
              disabled={publishing}
              data-testid="push-website-catalog"
              onClick={async () => {
                setPublishing(true);
                try {
                  const pub = await productsAPI.publishWebsite();
                  clearGasCache();
                  const n = Number(pub?.data?.count || 0);
                  const added = Number(pub?.data?.published || 0);
                  toast.success(`Website push: ${n} listed item(s)${added ? ` · ${added} visible` : ''}. Off items stay hidden.`);
                  fetchProducts();
                } catch (err) {
                  toast.error(err?.response?.data?.message || 'Website push failed');
                } finally {
                  setPublishing(false);
                }
              }}
            >
              <RefreshCw className={`h-4 w-4 mr-1.5 ${publishing ? 'animate-spin' : ''}`} />
              {publishing ? 'Pushing…' : 'Push to website'}
            </Button>
            <Button onClick={openCreateDialog} style={{ backgroundColor: '#c84208' }} className="text-white h-9 rounded-xl" data-testid="add-product-button">
              <Plus className="h-4 w-4 mr-1.5" />
              Add
            </Button>
          </div>
        )}
      />

      <div className="erp-filters erp-panel p-3 space-y-2">
          <div className="flex flex-wrap gap-1.5" data-testid="product-type-filter">
            {[
              { value: 'all', label: 'All' },
              { value: 'Product', label: 'Products' },
              { value: 'Service', label: 'Services' },
              ...(toCheck || typeFilter === 'prices' ? [{ value: 'prices', label: `Check prices (${toCheck})` }] : []),
            ].map((tab) => (
              <Button
                key={tab.value}
                type="button"
                size="sm"
                variant={typeFilter === tab.value ? 'default' : 'outline'}
                style={typeFilter === tab.value ? { backgroundColor: '#c84208' } : undefined}
                className={`h-7 text-xs rounded-lg ${typeFilter === tab.value ? 'text-white' : ''}`}
                onClick={() => setTypeFilter(tab.value)}
              >
                {tab.label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="sm:col-span-2 relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Search…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-9 text-sm rounded-xl"
                data-testid="product-search-input"
              />
              <FilterToggle active={!!categoryFilter} />
            </div>
            <Select value={categoryFilter} onValueChange={(v) => setCategoryFilter(v === 'all' ? undefined : v)}>
              <SelectTrigger className="erp-filter-more h-9 text-sm rounded-xl" data-testid="category-filter">
                <SelectValue placeholder="All categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {catalogLists.categories.map((cat) => (
                  <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {typeFilter === 'prices' && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-orange-50 px-3 py-2 text-sm text-gray-800" data-testid="price-check-help">
              <p className="min-w-0 flex-1 basis-60">{isAdmin
                ? 'These items have a price missing, or sell for no more than they cost. Edit each one, or fill missing purchase prices from purchases already received. Sale prices are not changed.'
                : 'These items have no sale price. Edit each one to add it.'}</p>
              {isAdmin && <Button type="button" variant="outline" size="sm" className="bg-white" disabled={filling} onClick={fillPurchasePrices} data-testid="fill-purchase-prices">{filling ? 'Filling…' : 'Fill from purchases'}</Button>}
            </div>
          )}
          <div className="mt-2 max-w-md">
            <SortBar value={sort} onChange={setSort} options={PRODUCT_SORT_OPTS} />
          </div>
      </div>

      <div className="erp-panel">
        <div className="py-3 px-4 border-b border-black/[0.05]">
          <h3 className="font-display text-sm font-bold text-ink">Catalog ({sorted.length})</h3>
        </div>
        <div className="px-3 pb-3 pt-3">
          {loading ? (
            <div className="text-center py-8 text-sm text-slate-500">Loading…</div>
          ) : sorted.length === 0 ? (
            <div className="text-center py-10">
              <Package className="h-8 w-8 mx-auto text-slate-300 mb-2" />
              <p className="text-sm text-slate-500 mb-3">No items yet.</p>
              <Button onClick={openCreateDialog} style={{ backgroundColor: '#c84208' }} className="text-white h-8 text-sm rounded-xl">
                <Plus className="h-3.5 w-3.5 mr-1" />Add first
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {sorted.slice(0, shown).map((product) => {
                const service = isServiceItem(product);
                const tracking = tracksInventory(product);
                const imgs = productImagesList(product);
                const img = productImageSrc(product);
                const price = shownPrice(product);
                const regular = Number(product.regularPrice ?? product.basePrice ?? product.rate) || 0;
                return (
                  <div
                    key={product.id}
                    className="rounded-xl border-2 border-gray-700 bg-white overflow-hidden hover:border-orange-500 hover:shadow-md transition-all"
                    data-testid={`product-card-${product.id}`}
                  >
                    <div className="aspect-square w-full bg-gray-50 overflow-hidden relative">
                      {!img && imgs[0] && productMediaKind(imgs[0]) === 'video' ? (
                        <video src={imgs[0]} controls preload="none" className="absolute inset-0 w-full h-full object-contain" />
                      ) : !img && imgs[0] ? (
                        <a href={imgs[0]} target="_blank" rel="noopener noreferrer" className="absolute inset-0 grid place-items-center underline">Open media</a>
                      ) : img ? (
                        <img src={img} alt="" className="absolute inset-0 w-full h-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center">
                          {service ? <Wrench className="h-8 w-8 text-gray-300" /> : <Package className="h-8 w-8 text-gray-300" />}
                        </div>
                      )}
                      {tracking && (
                        <span
                          className="absolute top-1.5 right-1.5 min-w-[2rem] h-8 px-2 rounded-lg bg-white/95 border-2 border-orange-500 text-orange-600 text-lg font-black leading-none flex items-center justify-center shadow-sm"
                          title="On-hand quantity"
                        >
                          {Number(product.stock ?? 0) || 0}
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 space-y-1">
                      <div className="flex items-start gap-1">
                        <p className="min-w-0 flex-1 text-sm font-semibold leading-snug line-clamp-2 min-h-[2.5rem] text-ink">{product.name}</p>
                        <CardMenu
                          name={product.name}
                          className="-mr-1.5 -mt-1"
                          testId={`product-menu-${product.id}`}
                          groups={[
                            {
                              items: [
                                { label: 'Edit', icon: Edit, onSelect: () => openEditDialog(product) },
                                isCatalogReady(product) && product.showOnWebsite !== false
                                  ? { label: 'Hide from website', icon: EyeOff, onSelect: () => setWebsiteVisibility(product, false), testId: `hide-website-${product.id}` }
                                  : { label: 'Show on website', icon: Globe, onSelect: () => setWebsiteVisibility(product, true), testId: `show-website-${product.id}` },
                              ],
                            },
                            { items: [{ label: 'Delete', icon: Trash2, danger: true, onSelect: () => handleDelete(product) }] },
                          ]}
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5 border-gray-600 text-gray-700">
                          {service ? 'Service' : 'Product'}
                        </Badge>
                        {imgs.length > 1 && (
                          <Badge className="text-[10px] px-1.5 py-0 h-5 bg-black text-white border-0">
                            {imgs.length} photos
                          </Badge>
                        )}
                        {isCatalogReady(product) && product.showOnWebsite !== false ? (
                          <Badge className="text-[10px] px-1.5 py-0 h-5 bg-emerald-600 text-white border-0">
                            <Globe className="h-3 w-3 mr-0.5" />Web
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5 text-gray-500">
                            Hidden
                          </Badge>
                        )}
                        {product.showOnTop ? (
                          <Badge className="text-[10px] px-1.5 py-0 h-5 bg-orange-600 text-white border-0">
                            Top
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-base font-bold" style={{ color: '#c84208' }}>
                        {regular > price && (
                          <span className="mr-1.5 text-xs font-medium text-gray-500 line-through">{formatCurrency(regular)}</span>
                        )}
                        {formatCurrency(price)}
                      </p>
                      {purchasePrice(product) > 0 && (
                        <p className="text-[11px] text-gray-700" data-testid={`product-cost-${product.id}`}>
                          Bought at {formatCurrency(purchasePrice(product))}, profit{' '}
                          <b className={price > purchasePrice(product) ? 'text-emerald-700' : 'text-red-700'}>{formatCurrency(price - purchasePrice(product))}</b>
                        </p>
                      )}
                      {typeFilter === 'prices' && <p className="text-[11px] font-semibold text-red-700">{priceProblem(product)}</p>}
                      {(product.optionGroups || []).length > 0 && (
                        <p className="truncate text-[11px] text-gray-600">{product.optionGroups.map((group) => `${group.name} (${group.choices.length})`).join(', ')}</p>
                      )}
                      {tracking ? (
                        <p
                          className="flex items-center gap-1 text-[11px] font-medium text-gray-700"
                          title="On-hand updates when a purchase is received"
                        >
                          <Boxes className="h-3.5 w-3.5" />
                          On-hand: <span className="font-bold">{Number(product.stock ?? 0) || 0}</span>
                          <span className="text-slate-500 ml-0.5">from purchases</span>
                        </p>
                      ) : !service ? (
                        <p className="text-[11px] text-slate-500">Stock not tracked</p>
                      ) : (
                        <p className="text-[11px] text-slate-500">Service — no quantity</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {!loading && sorted.length > shown && (
            <div className="pt-4 text-center">
              <Button type="button" variant="outline" className="h-10 rounded-xl" onClick={() => setShown((n) => n + PAGE)} data-testid="show-more-products">
                Show more ({sorted.length - shown} left)
              </Button>
            </div>
          )}
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="w-[calc(100%_-_1rem)] max-w-4xl max-h-[94dvh] overflow-y-auto bg-stone-100 sm:w-[calc(100%_-_2rem)]" data-testid="product-dialog">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold" style={{ color: '#24211e' }}>
              {editingProduct ? (isService ? 'Edit Service' : 'Edit Product') : (isService ? 'Add Service' : 'Add Product')}
            </DialogTitle>
            <DialogDescription>Prices, variations, stock and what the website shows.</DialogDescription>
          </DialogHeader>

          <ProductForm
            key={editingProduct?.id || 'new'}
            form={formData}
            onChange={(patch) => setFormData((previous) => ({ ...previous, ...patch }))}
            editing={editingProduct}
            products={products}
            catalogOptions={catalogLists}
            allowManualStock={allowManualStock}
            isReady={isCatalogReady}
            saving={saving}
            onSubmit={handleSave}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Products;
