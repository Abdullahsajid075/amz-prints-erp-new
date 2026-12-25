import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { GuardedPage } from '@/components/ui/unsaved-guard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormSection } from '@/components/ui/form-section';
import { PageHeader } from '@/components/shared/PageHeader';
import { companyAssetsAPI } from '@/services/api';
import { formatCurrency } from '@/utils/helpers';

const blank = { name: '', category: 'Furniture', quantity: 1, purchaseDate: '', purchaseCost: '', supplier: '' };
const categories = ['Furniture', 'Printing Equipment', 'Computers & IT', 'Office Equipment', 'Other'];
const errorMessage = (error, fallback) => error?.response?.data?.message || fallback;

function readSlip(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function CompanyAssets() {
  const unsaved = useRef(null);
  const [assets, setAssets] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    companyAssetsAPI.list()
      .then(({ data }) => setAssets(data))
      .catch((error) => setLoadError(errorMessage(error, 'Could not load company assets.')));
  }, []);

  function change(event) {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  }

  async function save(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const file = formElement.elements.slip.files[0];
    if (file && (file.size > 2 * 1024 * 1024 || !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
      toast.error('Choose a PDF, JPG, PNG or WebP purchase slip up to 2 MB.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await companyAssetsAPI.create({
        ...form,
        slipName: file?.name,
        slipData: file ? await readSlip(file) : '',
      });
      unsaved.current?.clear();
      setAssets((previous) => [data, ...previous]);
      setForm(blank);
      formElement.elements.slip.value = '';
      toast.success('Company asset saved.');
    } catch (error) {
      toast.error(errorMessage(error, 'Could not save the asset.'));
    } finally {
      setSaving(false);
    }
  }

  async function downloadSlip(asset) {
    try {
      const { data } = await companyAssetsAPI.slip(asset.id);
      const link = document.createElement('a');
      link.href = data.slip_data;
      link.download = data.slip_name;
      link.click();
    } catch (error) {
      toast.error(errorMessage(error, 'Could not download the purchase slip.'));
    }
  }

  return (
    <GuardedPage ref={unsaved} className="space-y-4">
      <PageHeader title="Company Assets" />
      {loadError && <p role="alert" className="text-red-700">{loadError}</p>}
      {!assets && !loadError && <p>Loading company assets…</p>}
      {assets && (
        <>
          <form onSubmit={save}><FormSection title="Add an asset" cols={4}>
            <label className="text-xs">Asset name<Input name="name" required maxLength={150} value={form.name} onChange={change} /></label>
            <label className="text-xs">Category<select name="category" className="block w-full rounded-md border px-3 text-sm" value={form.category} onChange={change}>
              {categories.map((category) => <option key={category}>{category}</option>)}
            </select></label>
            <label className="text-xs">Quantity<Input name="quantity" type="number" min="1" max="1000000" required value={form.quantity} onChange={change} /></label>
            <label className="text-xs">Purchase date<Input name="purchaseDate" type="date" value={form.purchaseDate} onChange={change} /></label>
            <label className="text-xs">Total purchase cost<Input name="purchaseCost" type="number" min="0" step="0.01" required value={form.purchaseCost} onChange={change} /></label>
            <label className="text-xs">Supplier<Input name="supplier" maxLength={150} value={form.supplier} onChange={change} /></label>
            <label className="col-span-2 text-xs">Purchase slip<Input name="slip" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" /></label>
            <Button type="submit" className="self-end justify-self-start" disabled={saving}>{saving ? 'Saving…' : 'Add Asset'}</Button>
            </FormSection></form>
          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b">
                {['Asset', 'Category', 'Qty', 'Supplier', 'Purchased', 'Total cost', 'Purchase slip'].map((label) => <th key={label} scope="col" className="p-3">{label}</th>)}
              </tr></thead>
              <tbody>
                {assets.map((asset) => (
                  <tr key={asset.id} className="border-b last:border-0">
                    <th scope="row" className="p-3">{asset.name}</th>
                    <td className="p-3">{asset.category}</td><td className="p-3">{asset.quantity}</td>
                    <td className="p-3">{asset.supplier || '—'}</td><td className="p-3">{asset.purchase_date || '—'}</td>
                    <td className="p-3">{formatCurrency(asset.purchase_cost)}</td>
                    <td className="p-3">{asset.slip_name ? <Button size="sm" variant="outline" onClick={() => downloadSlip(asset)}>Download slip</Button> : '—'}</td>
                  </tr>
                ))}
                {assets.length === 0 && <tr><td colSpan={7} className="p-4">No company assets recorded.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </GuardedPage>
  );
}
