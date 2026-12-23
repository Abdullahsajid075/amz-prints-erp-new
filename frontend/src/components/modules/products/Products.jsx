import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { productsAPI, settingsAPI } from '@/services/api';
import { formatCurrency } from '@/utils/helpers';
import { sortBy } from '@/utils/sortBy';
import SortBar from '@/components/shared/SortBar';
import PageHeader from '@/components/shared/PageHeader';
import { clearGasCache } from '@/services/gasClient';
import { productImageSrc, productImagesList, productMediaKind, MAX_PRODUCT_IMAGES } from '@/utils/productImage';
import {
  Plus, Search, Edit, Trash2, Package, X, Save, Wrench, Boxes, Globe, RefreshCw, EyeOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { DEFAULT_PRODUCT_CATEGORIES, DEFAULT_PRODUCT_MATERIALS, mergeInventorySettings } from '@/utils/moduleSettings';
import { isServiceItem, tracksInventory } from '@/utils/inventoryTrack';
import useInventoryMode from '@/hooks/useInventoryMode';
import OffsetPricingEditor from './OffsetPricingEditor';

const PRODUCT_SORT_OPTS = [
  { value: 'name', label: 'Name' },
  { value: 'basePrice', label: 'Price' },
  { value: 'stock', label: 'Stock' },
  { value: 'category', label: 'Category' },
];

const PRODUCT_CATEGORIES = DEFAULT_PRODUCT_CATEGORIES;
const MATERIALS = DEFAULT_PRODUCT_MATERIALS;

const emptyVariation = () => ({
  id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  name: '',
  size: '',
  color: '',
  material: '',
  price: '',
  sku: '',
  stock: '',
  image: '',
});

const emptyProduct = {
  name: '',
  category: '',
  productType: 'Product',
  description: '',
  fullDescription: '',
  basePrice: 0,
  salePrice: '',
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
  variations: [],
};

function isCatalogReady(product) {
  const imgs = productImagesList(product);
  const desc = String(product?.description || product?.fullDescription || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return imgs.length > 0 && desc.length >= 3;
}

const Products = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ field: 'name', dir: 'asc' });
  const [categoryFilter, setCategoryFilter] = useState(undefined);
  const [typeFilter, setTypeFilter] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [formData, setFormData] = useState(emptyProduct);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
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
    const matchSearch = !search || p.name?.toLowerCase().includes(search.toLowerCase());
    const matchCategory = !categoryFilter || p.category === categoryFilter;
    const productType = p.productType || 'Product';
    const matchType = typeFilter === 'all' || productType === typeFilter;
    return matchSearch && matchCategory && matchType;
  });

  const sorted = useMemo(() => sortBy(filteredProducts, sort, {
    name: (p) => p.name || '',
    basePrice: (p) => Number(p.basePrice ?? p.rate ?? 0) || 0,
    rate: (p) => Number(p.basePrice ?? p.rate ?? 0) || 0,
    stock: (p) => Number(p.stock ?? 0) || 0,
    category: (p) => p.category || '',
  }), [filteredProducts, sort]);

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
    const variations = Array.isArray(product.variations)
      ? product.variations.map((v, i) => ({
          id: v.id || `var_${i + 1}`,
          name: v.name || '',
          size: v.size || '',
          color: v.color || '',
          material: v.material || '',
          price: v.price != null && v.price !== '' ? String(v.price) : '',
          sku: v.sku || '',
          stock: v.stock != null && v.stock !== '' ? String(v.stock) : '',
          image: v.image || '',
        }))
      : [];
    setFormData({
      ...emptyProduct,
      ...product,
      basePrice: product.basePrice ?? product.rate ?? 0,
      salePrice: product.salePrice > 0 ? product.salePrice : '',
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
      variations,
    });
    setDialogOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const service = String(formData.productType || '').toLowerCase() === 'service';
      const variations = (formData.variations || [])
        .map((v, i) => ({
          id: v.id || `var_${i + 1}`,
          name: String(v.name || [v.size, v.color, v.material].filter(Boolean).join(' / ')).trim(),
          size: String(v.size || '').trim(),
          color: String(v.color || '').trim(),
          material: String(v.material || '').trim(),
          price: v.price === '' || v.price == null ? null : Number(v.price),
          sku: String(v.sku || '').trim(),
          stock: (() => {
            if (allowManualStock) return Math.max(0, Number(v.stock) || 0);
            const existingVar = (editingProduct?.variations || []).find((x) => String(x.id) === String(v.id));
            if (existingVar) return Math.max(0, Number(existingVar.stock) || 0);
            return 0;
          })(),
          image: String(v.image || '').trim(),
        }))
        .filter((v) => v.name || v.size || v.color || v.sku);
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
            variations,
            offsetPricing: null,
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
            stock: allowManualStock
              ? Math.max(0, Math.floor(Number(formData.stock) || 0))
              : (editingProduct ? Math.max(0, Math.floor(Number(editingProduct.stock) || 0)) : 0),
            trackInventory: formData.trackInventory !== false,
            images,
            replaceMedia,
            active: formData.active !== false,
            status: formData.active === false ? 'Inactive' : 'Active',
            showOnWebsite,
            showOnTop: showOnWebsite && !!formData.showOnTop,
            variations,
            offsetPricing: formData.offsetPricing || null,
          };
      const save = (body) => (editingProduct
        ? productsAPI.update(editingProduct.id, body)
        : productsAPI.create(body));
      await save(payload);
      toast.success(editingProduct
        ? (service ? 'Service updated' : 'Product updated')
        : (service ? 'Service created' : 'Product created'));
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
      await productsAPI.update(product.id, {
        name: product.name,
        category: product.category,
        productType: product.productType || 'Product',
        description: product.description || '',
        fullDescription: product.fullDescription || '',
        basePrice: product.basePrice ?? product.rate ?? 0,
        rate: product.basePrice ?? product.rate ?? 0,
        salePrice: product.salePrice,
        unit: product.unit || '',
        material: product.material || '',
        size: product.size || '',
        minQuantity: product.minQuantity,
        designer: product.designer || '',
        stock: Number(product.stock ?? 0) || 0,
        images: productImagesList(product),
        status: product.active === false ? 'Inactive' : (product.status || 'Active'),
        active: product.active !== false,
        showOnWebsite: !!visible,
        showOnTop: visible ? !!product.showOnTop : false,
        variations: product.variations || [],
        trackInventory: product.trackInventory,
      });
      try { await productsAPI.publishWebsite(); } catch { /* listing refresh is enough */ }
      clearGasCache();
      toast.success(visible ? `${product.name} shown on website` : `${product.name} hidden from website`);
      fetchProducts();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Website visibility update failed');
    }
  };

  const handleDelete = async (product) => {
    if (!window.confirm(`Delete "${product.name}"?`)) return;
    try {
      await productsAPI.delete(product.id);
      try { await productsAPI.publishWebsite(); } catch { /* listing refresh is enough */ }
      toast.success('Deleted');
      fetchProducts();
    } catch {
      toast.error('Delete failed');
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
              <Link to="/warehouse/inventory/settings">Categories, materials & variations</Link>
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

      <div className="erp-panel p-3 space-y-2">
          <div className="flex flex-wrap gap-1.5" data-testid="product-type-filter">
            {[
              { value: 'all', label: 'All' },
              { value: 'Product', label: 'Products' },
              { value: 'Service', label: 'Services' },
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
            </div>
            <Select value={categoryFilter} onValueChange={(v) => setCategoryFilter(v === 'all' ? undefined : v)}>
              <SelectTrigger className="h-9 text-sm rounded-xl" data-testid="category-filter">
                <SelectValue placeholder="All categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {catalogOptions.categories.map((cat) => (
                  <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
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
              {sorted.map((product) => {
                const service = isServiceItem(product);
                const tracking = tracksInventory(product);
                const imgs = productImagesList(product);
                const img = productImageSrc(product);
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
                    <div className="p-3 space-y-1.5">
                      <p className="text-sm font-semibold leading-snug line-clamp-2 min-h-[2.5rem]" style={{ color: '#24211e' }}>
                        {product.name}
                      </p>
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
                      {Number(product.salePrice) > 0 ? (
                        <p className="text-base font-bold" style={{ color: '#c84208' }}>
                          <span className="text-gray-400 text-xs font-medium line-through mr-1.5">
                            {formatCurrency(product.basePrice ?? product.rate ?? 0)}
                          </span>
                          {formatCurrency(product.salePrice)}
                        </p>
                      ) : (
                        <p className="text-base font-bold" style={{ color: '#c84208' }}>
                          {formatCurrency(product.basePrice ?? product.rate ?? 0)}
                        </p>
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
                      <div className="flex gap-1.5 pt-1">
                        <Button size="sm" variant="outline" className="h-8 flex-1 text-xs border-gray-600" onClick={() => openEditDialog(product)}>
                          <Edit className="h-3.5 w-3.5 mr-1" />Edit
                        </Button>
                        {isCatalogReady(product) && product.showOnWebsite !== false ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 px-2 text-xs"
                            title="Hide from website"
                            data-testid={`hide-website-${product.id}`}
                            onClick={() => setWebsiteVisibility(product, false)}
                          >
                            <EyeOff className="h-3.5 w-3.5 mr-1" />Hide
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 px-2 text-xs"
                            title="Show on website"
                            data-testid={`show-website-${product.id}`}
                            onClick={() => setWebsiteVisibility(product, true)}
                          >
                            <Globe className="h-3.5 w-3.5 mr-1" />Show
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={() => handleDelete(product)}>
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="w-[calc(100%_-_2rem)] max-w-4xl max-h-[90dvh] overflow-y-auto" data-testid="product-dialog">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold" style={{ color: '#24211e' }}>
              {editingProduct ? (isService ? 'Edit Service' : 'Edit Product') : (isService ? 'Add Service' : 'Add Product')}
            </DialogTitle>
            <DialogDescription>
              {isService
                ? 'Service: description + charges. No inventory quantity.'
                : 'Product photo + tracking. Quantity updates when a purchase is received.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <Label htmlFor="name">{isService ? 'Service name *' : 'Product name *'}</Label>
              <Input
                id="name"
                className="h-14 w-full !text-2xl font-bold"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
                data-testid="product-name-input"
              />
            </div>
            <div className="space-y-2">
              <Label>Product media links</Label>
              <p className="text-xs text-gray-600">Add up to 8 public image or video links. Saving a link replaces previously uploaded photos.</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {Array.from({ length: MAX_PRODUCT_IMAGES }, (_, index) => (
                  <Input
                    key={index}
                    aria-label={`Media link ${index + 1}`}
                    type="url"
                    placeholder={`Media link ${index + 1}`}
                    value={formData.mediaLinks?.[index] || ''}
                    onChange={(event) => {
                      const links = [...(formData.mediaLinks || [])];
                      links[index] = event.target.value;
                      setFormData((previous) => ({ ...previous, mediaLinks: links }));
                    }}
                  />
                ))}
              </div>
              {productImagesList(editingProduct).map((src, index) =>
                productMediaKind(src) === 'video' ? (
                  <video key={src} controls preload="none" src={src} className="max-h-40" />
                ) : productMediaKind(src) === 'link' ? (
                  <a key={src} href={src} target="_blank" rel="noopener noreferrer" className="block underline">Open media {index + 1}</a>
                ) : (
                  <img key={src} src={src} alt={`Product media ${index + 1}`} className="inline-block w-20 h-20 object-cover" referrerPolicy="no-referrer" />
                )
              )}
            </div>

            <div>
              <Label>Type</Label>
              <Select
                value={formData.productType || 'Product'}
                onValueChange={(v) => setFormData({
                  ...formData,
                  productType: v,
                  category: v === 'Service' ? (formData.category || 'Services') : formData.category,
                  unit: v === 'Service' ? 'service' : (formData.unit || 'per piece'),
                  trackInventory: v === 'Service' ? false : (formData.trackInventory !== false),
                  stock: v === 'Service' ? 0 : formData.stock,
                })}
              >
                <SelectTrigger data-testid="product-type-select"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Product">Product</SelectItem>
                  <SelectItem value="Service">Service</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-orange-100 bg-[#FFF6ED] px-3 py-2.5">
              <div>
                <Label htmlFor="show-on-website" className="text-sm font-semibold">Show on website</Label>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Off = hidden from the website. On only works with media and description. Incomplete items stay hidden.
                </p>
              </div>
              <Switch
                id="show-on-website"
                checked={isCatalogReady({ ...formData, images: formData.mediaLinks?.some(Boolean) ? formData.mediaLinks : formData.images }) && formData.showOnWebsite !== false}
                onCheckedChange={(v) => {
                  if (v && !isCatalogReady({ ...formData, images: formData.mediaLinks?.some(Boolean) ? formData.mediaLinks : formData.images })) {
                    toast.error('Add an HD image and description first');
                    setFormData({ ...formData, showOnWebsite: false, showOnTop: false });
                    return;
                  }
                  setFormData({ ...formData, showOnWebsite: !!v, showOnTop: v ? formData.showOnTop : false });
                }}
                data-testid="product-show-website-switch"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-orange-100 bg-[#FFF6ED] px-3 py-2.5">
              <div>
                <Label htmlFor="show-on-top" className="text-sm font-semibold">Show on top of website products</Label>
                <p className="text-[11px] text-gray-500 mt-0.5">Pinned to the top of the Products page listing</p>
              </div>
              <Switch
                id="show-on-top"
                checked={!!formData.showOnTop}
                onCheckedChange={(v) => setFormData({ ...formData, showOnTop: !!v })}
                data-testid="product-show-top-switch"
              />
            </div>

            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Basic information</p>

            {!isService && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                <div>
                  <Label htmlFor="track-inventory" className="text-sm font-semibold">Track inventory</Label>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    On = POS/delivery consume on-hand. Quantity comes from purchases (Received). Off = sell without stock.
                  </p>
                </div>
                <Switch
                  id="track-inventory"
                  checked={formData.trackInventory !== false}
                  onCheckedChange={(v) => setFormData({ ...formData, trackInventory: !!v })}
                  data-testid="product-track-inventory-switch"
                />
              </div>
            )}

            {isService ? (
              <>
                <div>
                  <Label htmlFor="description">Short description *</Label>
                  <Textarea
                    id="description"
                    placeholder="What this service includes…"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    rows={3}
                    required
                    data-testid="product-description-input"
                  />
                </div>
                <div>
                  <Label htmlFor="fullDescription">Full description</Label>
                  <Textarea
                    id="fullDescription"
                    placeholder="Detailed service info shown on the website product page…"
                    value={formData.fullDescription}
                    onChange={(e) => setFormData({ ...formData, fullDescription: e.target.value })}
                    rows={5}
                    data-testid="product-full-description-input"
                  />
                </div>
                <div>
                  <Label htmlFor="basePrice">Service Charges (Rs) *</Label>
                  <Input
                    id="basePrice"
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.basePrice}
                    onChange={(e) => setFormData({ ...formData, basePrice: parseFloat(e.target.value) || 0 })}
                    required
                    data-testid="product-price-input"
                  />
                </div>
                <div>
                  <Label htmlFor="salePrice">Sale price (Rs)</Label>
                  <Input
                    id="salePrice"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Optional — leave blank for no sale"
                    value={formData.salePrice}
                    onChange={(e) => setFormData({ ...formData, salePrice: e.target.value })}
                    data-testid="product-sale-price-input"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">Website shows old price struck through + this sale price.</p>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label>Category</Label>
                  <Select value={formData.category || undefined} onValueChange={(v) => setFormData({ ...formData, category: v })}>
                    <SelectTrigger data-testid="product-category-select"><SelectValue placeholder="Category" /></SelectTrigger>
                    <SelectContent>
                      {catalogOptions.categories.map((cat) => <SelectItem key={cat} value={cat}>{cat}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Material</Label>
                  <Select value={formData.material || undefined} onValueChange={(v) => setFormData({ ...formData, material: v })}>
                    <SelectTrigger><SelectValue placeholder="Material" /></SelectTrigger>
                    <SelectContent>
                      {catalogOptions.materials.map((mat) => <SelectItem key={mat} value={mat}>{mat}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Base / regular price (Rs) *</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.basePrice}
                    onChange={(e) => setFormData({ ...formData, basePrice: parseFloat(e.target.value) || 0 })}
                    required
                    data-testid="product-price-input"
                  />
                </div>
                <div>
                  <Label>Sale price (Rs)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Optional"
                    value={formData.salePrice}
                    onChange={(e) => setFormData({ ...formData, salePrice: e.target.value })}
                    data-testid="product-sale-price-input"
                  />
                  <p className="text-[11px] text-gray-500 mt-1">Shown as current price; regular price gets strikethrough.</p>
                </div>
                <div>
                  <Label>Unit</Label>
                  <Select value={formData.unit || 'per piece'} onValueChange={(v) => setFormData({ ...formData, unit: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="per piece">Per Piece</SelectItem>
                      <SelectItem value="per sq ft">Per Sq Ft</SelectItem>
                      <SelectItem value="per sq meter">Per Sq Meter</SelectItem>
                      <SelectItem value="per 100">Per 100</SelectItem>
                      <SelectItem value="per 1000">Per 1000</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Size</Label>
                  <Input value={formData.size} onChange={(e) => setFormData({ ...formData, size: e.target.value })} placeholder="e.g. A4" />
                </div>
                {formData.trackInventory !== false ? (
                  <div>
                    <Label>{allowManualStock ? 'On-hand (Inventory Mode)' : 'On-hand (from purchases)'}</Label>
                    <Input
                      type="number"
                      min="0"
                      value={formData.stock}
                      disabled={!allowManualStock}
                      onChange={(e) => setFormData({ ...formData, stock: Math.max(0, Number(e.target.value) || 0) })}
                      data-testid="product-stock-input"
                    />
                    <p className="text-[11px] text-gray-500 mt-1">
                      {allowManualStock
                        ? 'Inventory Mode is on. Set the correct on-hand quantity, then save.'
                        : 'Manual add/remove is locked. Turn on Inventory Mode in Product settings to correct stock, or receive a purchase order.'}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-[11px] text-slate-500">
                    Inventory off — this product sells without a stock quantity.
                  </div>
                )}
                <div>
                  <Label>Min quantity</Label>
                  <Input
                    type="number"
                    min="1"
                    step="1"
                    value={formData.minQuantity}
                    onChange={(e) => setFormData({ ...formData, minQuantity: Math.max(1, parseInt(e.target.value, 10) || 1) })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Short description</Label>
                  <Textarea
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    rows={2}
                    placeholder="Shown on product cards / lists"
                    data-testid="product-description-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label>Full description</Label>
                  <Textarea
                    value={formData.fullDescription}
                    onChange={(e) => setFormData({ ...formData, fullDescription: e.target.value })}
                    rows={5}
                    placeholder="Full details for the website product page"
                    data-testid="product-full-description-input"
                  />
                </div>
              </div>
            )}

            {formData.productType !== 'Service' && (
              <OffsetPricingEditor
                value={formData.offsetPricing}
                onChange={(offsetPricing) => setFormData((previous) => ({ ...previous, offsetPricing }))}
              />
            )}

            <div className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Label className="text-sm font-semibold">Variations</Label>
                  <p className="text-[11px] text-gray-500">Size, color, material, price, and SKU — used in orders, POS, and price tags. {allowManualStock ? 'Inventory Mode is on — you can correct variation quantities.' : 'Quantity comes from purchases.'}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8"
                  onClick={() => setFormData((prev) => ({
                    ...prev,
                    variations: [...(prev.variations || []), emptyVariation()],
                  }))}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />Add
                </Button>
              </div>
              {(formData.variations || []).length === 0 ? (
                <p className="text-xs text-gray-500">No variations — base price and stock are used.</p>
              ) : (
                <div className="space-y-3">
                  {(formData.variations || []).map((v, idx) => (
                    <div key={v.id || idx} className="rounded-lg border bg-slate-50/70 p-3 grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
                      <div className="md:col-span-2">
                        <Label className="text-[11px]">Label</Label>
                        <Input
                          value={v.name}
                          placeholder="A4 / Matte"
                          onChange={(e) => setFormData((prev) => {
                            const variations = [...(prev.variations || [])];
                            variations[idx] = { ...variations[idx], name: e.target.value };
                            return { ...prev, variations };
                          })}
                        />
                      </div>
                      <div>
                        <Label className="text-[11px]">Size</Label>
                        <Input
                          value={v.size}
                          placeholder="A4"
                          onChange={(e) => setFormData((prev) => {
                            const variations = [...(prev.variations || [])];
                            variations[idx] = { ...variations[idx], size: e.target.value };
                            return { ...prev, variations };
                          })}
                        />
                      </div>
                      <div>
                        <Label className="text-[11px]">Color</Label>
                        <Input
                          value={v.color}
                          onChange={(e) => setFormData((prev) => {
                            const variations = [...(prev.variations || [])];
                            variations[idx] = { ...variations[idx], color: e.target.value };
                            return { ...prev, variations };
                          })}
                        />
                      </div>
                      <div>
                        <Label className="text-[11px]">Material</Label>
                        <Input
                          value={v.material}
                          onChange={(e) => setFormData((prev) => {
                            const variations = [...(prev.variations || [])];
                            variations[idx] = { ...variations[idx], material: e.target.value };
                            return { ...prev, variations };
                          })}
                        />
                      </div>
                      <div>
                        <Label className="text-[11px]">Price</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={v.price}
                          placeholder="Base"
                          onChange={(e) => setFormData((prev) => {
                            const variations = [...(prev.variations || [])];
                            variations[idx] = { ...variations[idx], price: e.target.value };
                            return { ...prev, variations };
                          })}
                        />
                      </div>
                      <div>
                        <Label className="text-[11px]">SKU</Label>
                        <Input
                          value={v.sku}
                          onChange={(e) => setFormData((prev) => {
                            const variations = [...(prev.variations || [])];
                            variations[idx] = { ...variations[idx], sku: e.target.value };
                            return { ...prev, variations };
                          })}
                        />
                      </div>
                      <div>
                        <Label className="text-[11px]">On-hand</Label>
                        <Input
                          type="number"
                          min="0"
                          value={v.stock}
                          disabled={!allowManualStock}
                          title={allowManualStock ? 'Correct on-hand stock' : 'Quantity updates when a purchase is received'}
                          onChange={(e) => setFormData((prev) => {
                            const variations = [...(prev.variations || [])];
                            variations[idx] = { ...variations[idx], stock: e.target.value };
                            return { ...prev, variations };
                          })}
                        />
                      </div>
                      <div className="md:col-span-4">
                        <Label className="text-[11px]">Image URL (optional)</Label>
                        <Input
                          value={v.image}
                          placeholder="https://…"
                          onChange={(e) => setFormData((prev) => {
                            const variations = [...(prev.variations || [])];
                            variations[idx] = { ...variations[idx], image: e.target.value };
                            return { ...prev, variations };
                          })}
                        />
                      </div>
                      <div>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-9 w-9"
                          onClick={() => setFormData((prev) => ({
                            ...prev,
                            variations: (prev.variations || []).filter((_, i) => i !== idx),
                          }))}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                <X className="h-4 w-4 mr-1" />Cancel
              </Button>
              <Button type="submit" style={{ backgroundColor: '#c84208' }} className="text-white" disabled={saving}>
                <Save className="h-4 w-4 mr-1" />
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Products;
