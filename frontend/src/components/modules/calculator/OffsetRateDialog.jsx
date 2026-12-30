import React, { useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { loadCalculatorRates } from '@/services/calculatorRates';
import { formatCurrency } from '@/utils/helpers';
import { offsetFormFor, putOffsetRate } from '@/utils/offsetJob';
import {
  COLOUR_OPTIONS, PAPER_CATEGORIES, PAPER_QUALITIES, SIDE_OPTIONS, applyColourPlateCost, applyFinishedSize, applyPaperSelection, applyUnit, calculateFullCost, gsmsForSelection, sizesForCategory,
} from '@/utils/printingCostEngine';

function Choice({ label, value, options, onChange, testId }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <Label className="text-xs" htmlFor={id}>{label}</Label>
      <select id={id} className="mt-0.5 h-9 w-full rounded-md border border-input bg-white px-2 text-sm max-md:h-11" value={String(value)} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </div>
  );
}

function Amount({ label, value, onChange, testId }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <Label className="text-xs" htmlFor={id}>{label}</Label>
      <Input id={id} className="mt-0.5 h-9 bg-white" type="number" min="0" step="any" value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} />
    </div>
  );
}

/** The Cost Calculator's offset sums for one print job. `index` is the row to calculate again, or -1 for a new one. */
export default function OffsetRateDialog({ job, index, onClose, onUse }) {
  const row = job.costing.services[index];
  const [loaded, setLoaded] = useState(null);
  const [form, setForm] = useState(null);

  useEffect(() => {
    let gone = false;
    loadCalculatorRates().then(({ shared, values }) => {
      if (gone) return;
      setLoaded({ shared, ...values });
      setForm(offsetFormFor(job, row, values));
    });
    return () => { gone = true; };
    // Filled in once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const result = useMemo(() => (form ? calculateFullCost(form) : null), [form]);
  const problem = result && (result.problem || (!(Number(form.quantity) > 0) ? 'Enter the quantity' : ''));
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const paper = (patch) => setForm((prev) => applyPaperSelection(prev, loaded.rates, patch));

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto" data-testid="offset-dialog">
        <DialogHeader>
          <DialogTitle>Offset rate</DialogTitle>
          <DialogDescription>The same sums and rates as the Cost Calculator. Double side doubles the printing cost, not the sheets.</DialogDescription>
        </DialogHeader>
        {!form && <p className="py-6 text-center text-sm text-gray-600">Loading the rates…</p>}
        {form && (
          <>
            {!loaded.shared && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">These are the rates of this browser only. An admin should press Save rates once in Cost Calculator, Paper Rates.</p>}
            {row && !row.offsetForm && <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">Paper and plates have today&apos;s rates. If this job had other costs or its own profit, type them again.</p>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Amount label="Pieces to print" value={form.quantity} onChange={(quantity) => set({ quantity })} testId="offset-quantity" />
              <Amount label="Width" value={form.finishedWidth} onChange={(v) => setForm((prev) => applyFinishedSize(prev, { finishedWidth: v }))} testId="offset-width" />
              <Amount label="Height" value={form.finishedHeight} onChange={(v) => setForm((prev) => applyFinishedSize(prev, { finishedHeight: v }))} testId="offset-height" />
              <Choice label="Unit" value={form.unit} options={[{ id: 'inch', label: 'inch' }, { id: 'mm', label: 'mm' }]} onChange={(unit) => setForm((prev) => applyUnit(prev, unit))} testId="offset-unit" />
              <Choice label="Paper" value={form.paperCategory} options={PAPER_CATEGORIES} onChange={(paperCategory) => paper({ paperCategory })} testId="offset-paper" />
              <Choice label="Sheet" value={form.paperSizeId} options={sizesForCategory(loaded.rates, form.paperCategory)} onChange={(paperSizeId) => paper({ paperSizeId })} testId="offset-sheet" />
              <Choice label="GSM" value={form.paperGsm} options={gsmsForSelection(loaded.rates, form.paperCategory, form.paperSizeId).map((g) => ({ id: g, label: g }))} onChange={(paperGsm) => paper({ paperGsm })} testId="offset-gsm" />
              <Choice label="Quality" value={form.paperQuality} options={PAPER_QUALITIES} onChange={(paperQuality) => paper({ paperQuality })} testId="offset-quality" />
              <Choice label="Colour" value={form.colour} options={COLOUR_OPTIONS} onChange={(colour) => setForm((prev) => applyColourPlateCost(prev, loaded.plateCosts, colour))} testId="offset-colour" />
              <Choice label="Side" value={form.sides} options={SIDE_OPTIONS} onChange={(sides) => set({ sides })} testId="offset-sides" />
              <Amount label="Plates, one side" value={form.colourPlateCost} onChange={(colourPlateCost) => set({ colourPlateCost })} testId="offset-plates" />
              <Amount label="Press / sheet, one side" value={form.machineCostPerSheet} onChange={(machineCostPerSheet) => set({ machineCostPerSheet })} testId="offset-press" />
              <Amount label="Wastage %" value={form.wastagePct} onChange={(wastagePct) => set({ wastagePct })} testId="offset-wastage" />
              <Amount label="Other costs, whole job" value={form.miscCost} onChange={(miscCost) => set({ miscCost })} testId="offset-other" />
              <Amount label="Profit %" value={form.profitPct} onChange={(profitPct) => set({ profitPct })} testId="offset-profit" />
            </div>
            <div className="rounded-lg bg-[#FFF6ED] px-3 py-2 text-sm" data-testid="offset-result">
              {problem ? <p className="font-semibold text-red-700">{problem}</p> : (
                <>
                  <p className="text-xs text-gray-600">{result.piecesPerSheet} on a sheet. Sheets: {result.requiredSheets} + {result.wastageSheets} wastage = {result.finalSheets}</p>
                  <p className="text-xs text-gray-600">Paper {formatCurrency(result.paperCost)}, printing {formatCurrency(result.plateCost + result.printingCost)}, total cost {formatCurrency(result.totalProductionCost)}</p>
                  <p className="mt-1 flex flex-wrap items-baseline justify-between gap-2 font-semibold">Customer rate <strong className="text-lg text-[#a73206]" data-testid="offset-rate">{formatCurrency(result.customerRate)}</strong></p>
                  {!(Number(form.profitPct) > 0) && <p className="text-xs font-semibold text-amber-800">No profit is added yet.</p>}
                </>
              )}
            </div>
          </>
        )}
        <DialogFooter className="gap-2">
          <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
          <Button type="button" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={!form || !!problem} onClick={() => onUse(putOffsetRate(job, index, form, result))} data-testid="offset-use">Use this rate</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
