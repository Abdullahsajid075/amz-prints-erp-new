import React, { useState } from 'react';
import VariationsEditor from '@/components/modules/products/VariationsEditor';
import { LineOptions } from '@/components/shared/ProductOptionPicker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { productsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { catalogFieldsForOrderLine } from '@/utils/productImage';
import { groupsForSave, groupsProblem, lineChoices } from '@/utils/productOptions';
import { SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';

/** The chosen product's variations while booking, with a window to add or change them. */
export default function LineVariations({ product, line, onChange, onProductChanged, catalog = [], testId }) {
  const [groups, setGroups] = useState(null);
  const [saving, setSaving] = useState(false);
  if (!product) return null;
  const has = product.optionGroups?.length > 0;

  const save = async () => {
    const problem = groupsProblem(groups);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const { data } = await productsAPI.updateVariations(product.id, groupsForSave(groups));
      clearGasCache();
      // The answer has no purchase price, so the one already known stays.
      const updated = { ...product, optionGroups: data.optionGroups || [], variations: data.variations || [] };
      const known = updated.optionGroups.flatMap((group) => group.choices.map((choice) => choice.id));
      const kept = lineChoices(line).filter((id) => known.includes(id));
      onProductChanged(updated);
      onChange(catalogFieldsForOrderLine(updated, null, kept.length ? kept : null), updated);
      setGroups(null);
      toast.success(`Variations of ${product.name} saved`);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not save the variations');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <LineOptions product={product} line={line} onChange={(fields) => onChange(fields, product)} testId={testId} />
      <Button type="button" size="sm" variant="ghost" className="-ml-2 h-8 max-md:h-10 text-[#a73206] hover:bg-orange-50 hover:text-[#a73206]" onClick={() => setGroups(product.optionGroups || [])} data-testid={`${testId}-edit`}>
        <SlidersHorizontal className="mr-1.5 h-4 w-4" />{has ? 'Change variations' : 'Add variations'}
      </Button>
      <Dialog open={!!groups} onOpenChange={(open) => { if (!open) setGroups(null); }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Variations of {product.name}</DialogTitle>
            <DialogDescription>Such as size, colour or lamination, each with its own price. Saved on the product, so they also show next time and wherever this product is sold.</DialogDescription>
          </DialogHeader>
          <VariationsEditor groups={groups || []} onChange={setGroups} copyFrom={catalog.filter((p) => p.optionGroups?.length && p.id !== product.id)} />
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="button" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={saving} onClick={save} data-testid="save-variations">{saving ? 'Saving…' : 'Save variations'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
