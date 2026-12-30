import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { productsAPI, purchasesAPI, ordersAPI, settingsAPI, jobMaterialsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { Warehouse, Search, Package, Settings, Save, Barcode } from 'lucide-react';
import UpcomingItems from './UpcomingItems';
import StickerDialog from './StickerDialog';
import { isTypedLine, purchaseState } from '@/utils/purchaseOrder';
import { mergeInventorySettings, mergePosSettings, posStickerPayload } from '@/utils/moduleSettings';
import { isServiceItem, tracksInventory } from '@/utils/inventoryTrack';
import { isOpenBookingOrder } from '@/utils/purchaseNeeds';
import useInventoryMode from '@/hooks/useInventoryMode';
import { toast } from 'sonner';

const stockBadge = (stock, upcoming, lowAt) => {
  const s = Number(stock) || 0;
  const up = Number(upcoming) || 0;
  // Out of stock with inbound PO → Upcoming; otherwise Low / In Stock
  if (s <= 0 && up > 0) return { label: 'Upcoming', className: 'bg-blue-100 text-blue-800' };
  if (s <= lowAt) return { label: 'Low', className: 'bg-red-100 text-red-800' };
  return { label: 'In Stock', className: 'bg-green-100 text-green-800' };
};

const Inventory = () => {
  const [products, setProducts] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [lowDefault, setLowDefault] = useState(5);
  const [draftStock, setDraftStock] = useState({});
  const [savingId, setSavingId] = useState('');
  const [materials, setMaterials] = useState({});
  const [sticker, setSticker] = useState(() => posStickerPayload());
  const [stickerProducts, setStickerProducts] = useState(null);
  const { active: allowManualStock } = useInventoryMode();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, purchRes, ordRes] = await Promise.all([
        productsAPI.getAll(),
        purchasesAPI.getAll(),
        ordersAPI.getAll().catch(() => ({ data: [] })),
      ]);
      setProducts(prodRes.data || []);
      setPurchases(purchRes.data || []);
      setOrders(ordRes.data || []);
      setDraftStock({});
    } catch (err) {
      console.error(err);
      toast.error('Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    jobMaterialsAPI.getAll().then((res) => setMaterials(res.data || {})).catch(() => {});
  }, []);

  useEffect(() => {
    settingsAPI.get().then((res) => {
      setLowDefault(mergeInventorySettings(res.data || {}).defaultLowStock);
      setSticker(posStickerPayload(mergePosSettings(res.data || {})));
    }).catch(() => {});
  }, []);

  const upcomingByProduct = useMemo(() => {
    const map = {};
    purchases.forEach((po) => {
      if (purchaseState(po) !== 'Upcoming') return;
      (po.items || []).forEach((item) => {
        if (isTypedLine(item)) return;
        const key = item.productId || item.name;
        if (!key) return;
        map[key] = (map[key] || 0) + (Number(item.quantity) || 0);
      });
    });
    return map;
  }, [purchases]);

  const reservedByProduct = useMemo(() => {
    const map = {};
    orders.forEach((order) => {
      if (!isOpenBookingOrder(order)) return;
      (order.products || order.items || order.lineItems || []).forEach((item) => {
        if (isServiceItem(item) || !tracksInventory(item)) return;
        const qty = Number(item.quantity) || 0;
        const key = item.productId || item.name;
        if (key) map[key] = (map[key] || 0) + qty;
      });
    });
    return map;
  }, [orders]);

  const rows = useMemo(() => {
    return products
      .filter((p) => tracksInventory(p) && !isServiceItem(p))
      .map((p) => {
        const stock = Number(p.stock) || 0;
        const lowAt = Number(p.lowStockAlert ?? p.reorderLevel ?? lowDefault) || lowDefault;
        const upcoming = (upcomingByProduct[p.id] || 0) + (upcomingByProduct[p.name] || 0);
        const reserved = (reservedByProduct[p.id] || 0) + (reservedByProduct[p.name] || 0);
        const badge = stockBadge(stock, upcoming, lowAt);
        return { ...p, stock, reserved, upcoming, lowAt, badge };
      })
      .filter((p) => {
        if (!search) return true;
        const q = search.toLowerCase();
        return p.name?.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q) || p.category?.toLowerCase().includes(q);
      });
  }, [products, upcomingByProduct, reservedByProduct, search, lowDefault]);

  const draftOf = (key, stock) => (draftStock[key] != null ? draftStock[key] : stock);
  const setDraft = (key, value) => setDraftStock((prev) => ({ ...prev, [key]: value }));

  const saveStock = async (product) => {
    const quantity = (key, stock) => Math.max(0, Number(draftOf(key, stock)) || 0);
    // Only the quantity is sent, so a price changed meanwhile stays. With choices, the total is their sum.
    const body = product.variations?.length
      ? { optionGroups: product.optionGroups.map((group) => (group.stock
        ? { ...group, choices: group.choices.map((choice) => ({ ...choice, stock: quantity(`${product.id}::${choice.id}`, choice.stock) })) }
        : group)) }
      : { stock: quantity(product.id, product.stock) };
    setSavingId(product.id);
    try {
      const { data: saved } = await productsAPI.update(product.id, body);
      clearGasCache();
      toast.success(`${product.name}: on-hand set to ${Number(saved.stock)}`);
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, ...saved } : p)));
      setDraftStock((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== product.id && !key.startsWith(`${product.id}::`))));
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update stock');
    } finally {
      setSavingId('');
    }
  };

  const stickerButton = (product) => (
    <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setStickerProducts([product])} aria-label={`Print stickers for ${product.name}`} data-testid={`inventory-sticker-${product.id}`}>
      <Barcode className="h-4 w-4 mr-1" />Stickers
    </Button>
  );

  const stats = {
    total: rows.length,
    inStock: rows.filter((r) => r.badge.label === 'In Stock').length,
    low: rows.filter((r) => r.badge.label === 'Low').length,
    upcoming: rows.filter((r) => r.upcoming > 0).length,
  };

  return (
    <div className="space-y-6" data-testid="inventory-page">
      <div>
        <div className="erp-page-banner flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold" style={{ color: '#24211e' }}>Inventory</h1>
            <p className="text-gray-600 mt-1">
              {allowManualStock
                ? 'Inventory Mode is on. You can correct on-hand stock until the countdown ends. POS and delivery still consume stock.'
                : 'On-hand quantity updates when a purchase is Received. Manual add/remove is locked. Turn on Inventory Mode in Product settings to correct stock.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={loading || !rows.length} onClick={() => setStickerProducts(rows)} data-testid="inventory-stickers">
              <Barcode className="h-4 w-4 mr-1" />Print stickers
            </Button>
            <Button asChild variant="outline">
              <Link to="/warehouse/inventory/settings"><Settings className="h-4 w-4 mr-1" />Product settings</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Products</p><p className="text-2xl font-bold">{stats.total}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">In Stock</p><p className="text-2xl font-bold text-green-600">{stats.inStock}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Low</p><p className="text-2xl font-bold text-red-600">{stats.low}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-xs text-gray-500 uppercase font-medium mb-1">Upcoming</p><p className="text-2xl font-bold text-blue-600">{stats.upcoming}</p></CardContent></Card>
      </div>

      {!loading && <UpcomingItems purchases={purchases} />}

      <Card>
        <CardContent className="p-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
            <Input
              placeholder="Search products..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
              data-testid="inventory-search"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Warehouse className="h-5 w-5" />
            Stock Overview
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="text-center py-8 text-gray-500">Loading...</div>
          ) : rows.length === 0 ? (
            <div className="text-center py-12">
              <Package className="h-12 w-12 mx-auto text-gray-300 mb-3" />
              <p className="text-gray-500">No products found.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full" data-testid="inventory-table">
                <thead>
                  <tr className="border-b bg-gray-50">
                    <th className="text-left py-3 px-3 text-xs uppercase font-semibold text-gray-600">Product</th>
                    <th className="text-right py-3 px-3 text-xs uppercase font-semibold text-gray-600">Stock</th>
                    <th className="text-right py-3 px-3 text-xs uppercase font-semibold text-gray-600">Reserved</th>
                    <th className="text-right py-3 px-3 text-xs uppercase font-semibold text-gray-600">Upcoming</th>
                    <th className="text-left py-3 px-3 text-xs uppercase font-semibold text-gray-600">Status</th>
                    <th className="hidden text-right py-3 px-3 text-xs uppercase font-semibold text-gray-600 md:table-cell">Stickers</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="border-b hover:bg-orange-50 transition-colors" data-testid={`inventory-row-${p.id}`}>
                      <td className="py-3 px-3">
                        <p className="font-semibold" style={{ color: '#24211e' }}>{p.name}</p>
                        <p className="text-xs text-gray-500">{[p.sku, p.category].filter(Boolean).join(' · ')}</p>
                        <div className="mt-2 md:hidden">{stickerButton(p)}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-bold">
                        <div className="inline-flex items-center justify-end gap-1">
                          {allowManualStock && !p.variations?.length ? (
                            <Input
                              type="number"
                              min="0"
                              step="any"
                              aria-label={`${p.name} on-hand`}
                              className="h-8 w-20 text-right"
                              value={draftOf(p.id, p.stock)}
                              onChange={(e) => setDraft(p.id, e.target.value)}
                              data-testid={`inventory-stock-input-${p.id}`}
                            />
                          ) : Number(p.stock.toFixed(2))}
                          {allowManualStock && (
                            <Button
                              type="button"
                              size="sm"
                              className="h-8 text-white"
                              style={{ backgroundColor: '#c84208' }}
                              disabled={savingId === p.id}
                              onClick={() => saveStock(p)}
                              aria-label={`Save ${p.name} on-hand`}
                              data-testid={`inventory-save-${p.id}`}
                            >
                              <Save className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                        {(p.variations || []).map((choice) => (
                          <div key={choice.id} className="mt-1 flex items-center justify-end gap-2 text-xs font-normal text-gray-600" data-testid={`inventory-choice-${choice.id}`}>
                            <span>{choice.name}</span>
                            {allowManualStock ? (
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                aria-label={`${p.name} ${choice.name} on-hand`}
                                className="h-7 w-20 text-right"
                                value={draftOf(`${p.id}::${choice.id}`, choice.stock)}
                                onChange={(e) => setDraft(`${p.id}::${choice.id}`, e.target.value)}
                              />
                            ) : <b className="tabular-nums">{Number(Number(choice.stock || 0).toFixed(2))}</b>}
                          </div>
                        ))}
                        {materials[p.id]?.sheetsPerPack > 1 && (
                          <p className="text-xs font-normal text-gray-600" data-testid={`inventory-sheets-${p.id}`}>
                            {Math.floor(p.stock * materials[p.id].sheetsPerPack + 1e-4)} sheets
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right text-gray-600">{p.reserved}</td>
                      <td className="py-3 px-3 text-right text-blue-700">{p.upcoming || 0}</td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge className={p.badge.className}>{p.badge.label}</Badge>
                          {p.upcoming > 0 && p.badge.label !== 'Upcoming' && (
                            <Badge className="bg-blue-100 text-blue-800">Upcoming</Badge>
                          )}
                        </div>
                      </td>
                      <td className="hidden py-3 px-3 text-right md:table-cell">{stickerButton(p)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      {stickerProducts && <StickerDialog products={stickerProducts} catalog={products} sticker={sticker} onClose={() => setStickerProducts(null)} />}
    </div>
  );
};

export default Inventory;
