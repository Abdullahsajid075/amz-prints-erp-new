import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const newId = () => `offset-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const choice = (label = '', amount = '') => ({ id: newId(), label, amount, basis: 'per_piece' });

function initialPricing() {
  return {
    enabled: true,
    minQuantity: 1,
    maxQuantity: 100000,
    groups: [
      { id: 'printing', label: 'Printing colours', visible: true, choices: ['4 colours', '2 colours', '1 colour'].map((label) => choice(label)) },
      { id: 'material', label: 'Paper / card material', visible: true, choices: [choice()] },
      { id: 'sides', label: 'Printing side', visible: true, choices: [choice('Single-sided', 0), choice('Double-sided')] },
      { id: 'binding', label: 'Binding', visible: false, choices: [] },
      { id: 'numbering', label: 'Serial numbering', visible: false, choices: [] },
      { id: 'perforation', label: 'Perforation', visible: false, choices: [] },
    ],
  };
}

export default function OffsetPricingEditor({ value, onChange }) {
  const groups = value?.groups || [];
  const editGroup = (id, edit) => onChange({
    ...value,
    groups: groups.map((group) => group.id === id ? edit(group) : group),
  });
  const editChoice = (groupId, choiceId, updates) => editGroup(groupId, (group) => ({
    ...group,
    choices: group.choices.map((item) => item.id === choiceId ? { ...item, ...updates } : item),
  }));

  return (
    <section className="space-y-3 rounded-lg border p-3">
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={value?.enabled === true}
          onChange={(e) => onChange(value ? { ...value, enabled: e.target.checked } : initialPricing())} />
        Offset printing pricing for website
      </label>
      {value?.enabled && (
        <>
          <p className="text-xs text-gray-600">Customers choose one value in each visible group. Prices are added together. Enter 0 for a free choice.</p>
          <div className="grid grid-cols-2 gap-2">
            {['minQuantity', 'maxQuantity'].map((key) => (
              <label key={key} className="text-xs">
                {key === 'minQuantity' ? 'Minimum quantity' : 'Maximum quantity'}
                <Input type="number" min="1" max="1000000" step="1" required value={value[key]}
                  onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
              </label>
            ))}
          </div>
          {groups.map((group) => (
            <div key={group.id} className="space-y-2 rounded-md border p-2">
              <div className="flex flex-wrap items-center gap-2">
                <Input aria-label="Option group name" className="h-8 w-52" value={group.label} required maxLength={100}
                  onChange={(e) => editGroup(group.id, (item) => ({ ...item, label: e.target.value }))} />
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={group.visible}
                    onChange={(e) => editGroup(group.id, (item) => ({ ...item, visible: e.target.checked }))} />
                  Show on website
                </label>
                <Button type="button" variant="ghost" size="sm"
                  onClick={() => onChange({ ...value, groups: groups.filter((item) => item.id !== group.id) })}>Remove group</Button>
              </div>
              {group.choices.map((item) => (
                <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)] gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_auto]">
                  <Input aria-label="Choice name" placeholder="Choice name" value={item.label} required maxLength={100}
                    onChange={(e) => editChoice(group.id, item.id, { label: e.target.value })} />
                  <Input aria-label="Choice price in rupees" placeholder="Rs" type="number" min="0" step="0.01" required value={item.amount}
                    onChange={(e) => editChoice(group.id, item.id, { amount: e.target.value })} />
                  <select aria-label="Price basis" className="rounded-md border bg-white px-2 text-xs" value={item.basis}
                    onChange={(e) => editChoice(group.id, item.id, { basis: e.target.value })}>
                    <option value="per_piece">Per piece</option>
                    <option value="fixed">Fixed per line</option>
                  </select>
                  <Button type="button" variant="ghost" size="sm"
                    onClick={() => editGroup(group.id, (current) => ({
                      ...current, choices: current.choices.filter((entry) => entry.id !== item.id),
                    }))}>Remove</Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" disabled={group.choices.length >= 30}
                onClick={() => editGroup(group.id, (item) => ({ ...item, choices: [...item.choices, choice()] }))}>Add choice</Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" disabled={groups.length >= 20}
            onClick={() => onChange({ ...value, groups: [...groups, { id: newId(), label: '', visible: true, choices: [] }] })}>
            Add custom option group
          </Button>
        </>
      )}
    </section>
  );
}
