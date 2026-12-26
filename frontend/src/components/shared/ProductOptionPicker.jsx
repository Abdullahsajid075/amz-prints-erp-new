import React from 'react';
import { Check } from 'lucide-react';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import { formatCurrency } from '@/utils/helpers';
import { catalogFieldsForOrderLine } from '@/utils/productImage';
import { choiceColour, hasChoice, lineChoices, toggleChoice } from '@/utils/productOptions';

function priceNote(group, choice) {
  const amount = Number(choice.price) || 0;
  if (!amount) return '';
  return group.full ? formatCurrency(amount) : `+ ${formatCurrency(amount)}`;
}

const chip = (on) => `inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-left text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary ${
  on ? 'border-[#c84208] bg-[#fff1e8] text-[#8f2c04]' : 'border-gray-300 bg-white text-gray-800 hover:border-[#c84208]'}`;

/** Choose the variations of a product, the way each one was set up on the product form. */
export default function ProductOptionPicker({ groups = [], value = [], onChange, testId = 'options' }) {
  const markUnsaved = useMarkUnsaved();
  const choose = (group, id) => {
    markUnsaved?.();
    onChange(toggleChoice(group, value, id));
  };

  return (
    <div className="space-y-3" data-testid={testId}>
      {groups.map((group) => {
        const picked = group.choices.filter((choice) => value.includes(choice.id));
        const many = group.type === 'check';
        const row = group.type === 'list' || many;
        return (
          <fieldset key={group.id} className="min-w-0" data-testid={`${testId}-${group.id}`}>
            <legend className="mb-1 text-xs font-semibold text-gray-700">
              {group.name}
              <span className="font-normal text-gray-500">{group.required ? ' *' : ' (optional)'}</span>
            </legend>
            {group.type === 'select' ? (
              <select
                aria-label={group.name}
                className="h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm"
                value={picked[0]?.id || ''}
                onChange={(event) => choose(group, event.target.value)}
              >
                {(!group.required || !picked.length) && <option value="">{group.required ? `Select ${group.name}` : 'None'}</option>}
                {group.choices.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {[choice.name, priceNote(group, choice)].filter(Boolean).join('  ')}
                  </option>
                ))}
              </select>
            ) : (
              <div role={many ? 'group' : 'radiogroup'} aria-label={group.name} className={row ? 'grid gap-1.5' : 'flex flex-wrap gap-1.5'}>
                {group.choices.map((choice) => {
                  const on = value.includes(choice.id);
                  const note = priceNote(group, choice);
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      role={many ? 'checkbox' : 'radio'}
                      aria-checked={on}
                      className={`${chip(on)} ${row ? 'w-full' : ''}`}
                      onClick={() => choose(group, choice.id)}
                    >
                      {row && (
                        <span className={`grid h-4 w-4 shrink-0 place-items-center border ${many ? 'rounded' : 'rounded-full'} ${on ? 'border-[#c84208] bg-[#c84208] text-white' : 'border-gray-400 bg-white'}`}>
                          {on && (many ? <Check className="h-3 w-3" strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full bg-white" />)}
                        </span>
                      )}
                      {group.type === 'color' && choiceColour(choice) && (
                        <span className="h-5 w-5 shrink-0 rounded-full border border-black/20" style={{ backgroundColor: choiceColour(choice) }} />
                      )}
                      <span className={row ? 'min-w-0 flex-1' : ''}>{choice.name}</span>
                      {note && <span className="shrink-0 text-xs font-normal tabular-nums text-gray-600">{note}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}

/** The same choices under a product on an order, invoice or quotation line. */
export function LineOptions({ product, line, onChange, testId }) {
  if (!hasChoice(product)) return null;
  return (
    <div className="mt-2 rounded-lg border border-gray-200 bg-stone-50 p-2.5">
      <ProductOptionPicker
        groups={product.optionGroups}
        value={lineChoices(line)}
        onChange={(ids) => onChange(catalogFieldsForOrderLine(product, null, ids))}
        testId={testId}
      />
    </div>
  );
}
