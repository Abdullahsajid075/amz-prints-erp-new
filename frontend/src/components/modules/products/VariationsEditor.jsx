import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useMarkUnsaved } from '@/components/ui/unsaved-guard';
import { ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { OPTION_TYPES, choiceColour, choicesFromText, copyGroups, emptyChoice, emptyGroup } from '@/utils/productOptions';

const STARTERS = [
  { label: 'Size', name: 'Size' },
  { label: 'Colour', name: 'Colour', type: 'color' },
  { label: 'Material', name: 'Material' },
  { label: 'Lamination', name: 'Lamination', choices: ['Gloss', 'Matte'] },
  { label: 'Printing side', name: 'Printing side', choices: ['Single side', 'Double side'] },
  { label: 'Other', name: '' },
];

const SELECT = 'h-9 w-full rounded-md border border-input bg-white px-2 text-sm';
const moveUp = (list, index) => list.map((item, i) => (i === index - 1 ? list[index] : i === index ? list[index - 1] : item));

function ChoiceRow({ group, choice, index, showStock, manualStock, onChange, onRemove, onUp }) {
  const [more, setMore] = useState(false);
  const set = (field) => (event) => onChange({ ...choice, [field]: event.target.value });
  const id = (field) => `${field}-${choice.id}`;
  return (
    <li className="rounded-lg bg-stone-50 p-2" data-testid={`choice-${index}`}>
      <div className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
        {group.type === 'color' && (
          <input type="color" aria-label={`Choice ${index + 1} colour`} className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-white p-1" value={choiceColour(choice) || '#cccccc'} onChange={set('color')} />
        )}
        <Input aria-label={`Choice ${index + 1} name`} className={`h-9 min-w-0 bg-white sm:flex-1 sm:basis-0 ${group.type === 'color' ? 'flex-1 basis-[calc(100%-2.75rem)]' : 'basis-full'}`} placeholder={`Choice ${index + 1}`} value={choice.name} onChange={set('name')} />
        <div className="relative min-w-0 flex-1 sm:w-36 sm:flex-none">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-500">{group.full ? 'Rs' : '+ Rs'}</span>
          <Input aria-label={`Choice ${index + 1} price`} className={`h-9 bg-white tabular-nums ${group.full ? 'pl-8' : 'pl-11'}`} type="number" min="0" step="0.01" placeholder={group.full ? 'Same' : '0'} value={choice.price} onChange={set('price')} />
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-9 w-8 shrink-0 text-gray-500" disabled={index === 0} onClick={onUp} aria-label={`Move choice ${index + 1} up`}><ArrowUp className="h-4 w-4" /></Button>
        <Button type="button" variant="ghost" size="icon" className="h-9 w-8 shrink-0 text-gray-500" aria-expanded={more} onClick={() => setMore(!more)} aria-label={`More for choice ${index + 1}`}><ChevronDown className={`h-4 w-4 transition-transform ${more ? 'rotate-180' : ''}`} /></Button>
        <Button type="button" variant="ghost" size="icon" className="h-9 w-8 shrink-0 text-gray-500 hover:text-red-700" onClick={onRemove} aria-label={`Remove choice ${index + 1}`}><Trash2 className="h-4 w-4" /></Button>
      </div>
      {(more || showStock) && (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {showStock && (
            <div>
              <Label className="text-xs" htmlFor={id('stock')}>On-hand</Label>
              <Input id={id('stock')} className="h-8 bg-white" type="number" min="0" value={choice.stock} disabled={!manualStock} onChange={set('stock')} />
            </div>
          )}
          {more && (
            <>
              <div>
                <Label className="text-xs" htmlFor={id('sku')}>SKU / barcode</Label>
                <Input id={id('sku')} className="h-8 bg-white" value={choice.sku} onChange={set('sku')} />
              </div>
              <div className="col-span-2">
                <Label className="text-xs" htmlFor={id('image')}>Photo link</Label>
                <Input id={id('image')} className="h-8 bg-white" placeholder="https://" value={choice.image} onChange={set('image')} />
              </div>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** Adds one choice, or many at once when they are typed with commas between them. */
function AddChoices({ index, onAdd }) {
  const [text, setText] = useState('');
  const add = () => {
    onAdd(text.trim() ? choicesFromText(text) : [emptyChoice()]);
    setText('');
  };
  return (
    <div className="mt-1.5 flex items-center gap-1.5">
      <Input aria-label="Add choices" className="h-9 min-w-0 flex-1 border-dashed bg-white" placeholder="Add choices: A, B, C" value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => { if (text.trim()) add(); }}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (text.trim()) add(); } }}
        data-testid={`add-choices-text-${index}`} />
      {/* The box keeps the cursor, so leaving it does not add the same text twice. */}
      <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 text-[#a73206]" onMouseDown={(event) => event.preventDefault()} onClick={add} data-testid={`add-choice-${index}`}>
        <Plus className="mr-1 h-4 w-4" />Add choice
      </Button>
    </div>
  );
}

/** Groups of variations, each with its own choices, prices and way of choosing. */
export default function VariationsEditor({ groups = [], onChange, copyFrom = [], tracked = false, manualStock = false }) {
  const markUnsaved = useMarkUnsaved();
  const change = (next) => { markUnsaved?.(); onChange(next); };
  const edit = (index, patch) => change(groups.map((group, i) => {
    if (i === index) return { ...group, ...patch };
    // Only one variation can hold the full price, and only one can count stock.
    return { ...group, full: patch.full ? false : group.full, stock: patch.stock ? false : group.stock };
  }));
  const setChoices = (index, choices) => edit(index, { choices });

  return (
    <div className="space-y-3" data-testid="variations-editor">
      {groups.map((group, index) => {
        const single = group.type !== 'check';
        const countsStock = tracked && single && group.required && group.stock;
        return (
          <div key={group.id} className="rounded-xl border border-gray-200 bg-white p-3" data-testid={`variation-${index}`}>
            <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_11rem]">
              <div className="col-span-2 sm:col-span-1">
                <Label className="text-xs" htmlFor={`name-${group.id}`}>Variation name</Label>
                <Input id={`name-${group.id}`} className="h-9 font-semibold" placeholder="Such as Size" value={group.name} onChange={(event) => edit(index, { name: event.target.value })} />
              </div>
              <div>
                <Label className="text-xs" htmlFor={`type-${group.id}`}>Selection type</Label>
                <select id={`type-${group.id}`} className={SELECT} value={group.type} onChange={(event) => {
                  const type = event.target.value;
                  edit(index, { type, ...(type === 'check' ? { full: false, stock: false, required: false } : {}) });
                }}>
                  {OPTION_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                </select>
              </div>
              <div>
                <Label className="text-xs" htmlFor={`price-${group.id}`}>Price of a choice</Label>
                <select id={`price-${group.id}`} className={SELECT} value={group.full ? 'full' : 'extra'} disabled={!single} onChange={(event) => edit(index, { full: event.target.value === 'full' })}>
                  <option value="extra">Extra, added on top</option>
                  <option value="full">Full price</option>
                </select>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-6 gap-y-2">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={group.required} onCheckedChange={(required) => edit(index, { required, ...(required ? {} : { stock: false }) })} data-testid={`variation-required-${index}`} />
                {group.required ? 'Required' : 'Optional'}
              </label>
              {tracked && single && group.required && (
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={group.stock} onCheckedChange={(stock) => edit(index, { stock })} data-testid={`variation-stock-${index}`} />
                  Count stock for each choice
                </label>
              )}
              <div className="-my-1 ml-auto flex">
                <Button type="button" variant="ghost" size="icon" className="h-9 w-8 text-gray-500" disabled={index === 0} onClick={() => change(moveUp(groups, index))} aria-label={`Move ${group.name || 'variation'} up`}><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-9 w-8 text-gray-500 hover:text-red-700" onClick={() => change(groups.filter((_, i) => i !== index))} aria-label={`Remove ${group.name || 'variation'}`}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
            <ul className="mt-2.5 space-y-1.5">
              {group.choices.map((choice, i) => (
                <ChoiceRow key={choice.id} group={group} choice={choice} index={i} showStock={countsStock} manualStock={manualStock}
                  onChange={(next) => setChoices(index, group.choices.map((item) => (item.id === choice.id ? next : item)))}
                  onRemove={() => setChoices(index, group.choices.filter((item) => item.id !== choice.id))}
                  onUp={() => setChoices(index, moveUp(group.choices, i))} />
              ))}
            </ul>
            <AddChoices index={index} onAdd={(added) => setChoices(index, [...group.choices.filter((choice) => added.length < 2 || choice.name || choice.price), ...added])} />
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm text-gray-600">{groups.length ? 'Add another' : 'Add a variation'}</span>
        {STARTERS.map((starter) => (
          <Button key={starter.label} type="button" variant="outline" size="sm" className="h-8 rounded-full" disabled={groups.length >= 10} onClick={() => change([...groups, { ...emptyGroup(starter.name, starter.choices), ...(starter.type ? { type: starter.type } : {}) }])} data-testid={`add-variation-${starter.label.toLowerCase().replace(' ', '-')}`}>
            <Plus className="mr-1 h-3.5 w-3.5" />{starter.label}
          </Button>
        ))}
        {copyFrom.length > 0 && (
          <select aria-label="Copy variations from another product" className="h-8 max-w-full rounded-full border border-input bg-white px-3 text-sm" value="" data-testid="copy-variations"
            onChange={(event) => {
              const source = copyFrom.find((product) => String(product.id) === event.target.value);
              const added = copyGroups(source?.optionGroups);
              // Only one variation can hold the full price, and only one can count stock.
              const taken = (field) => groups.some((group) => group[field]);
              change([...groups, ...added.map((group) => ({ ...group, full: group.full && !taken('full'), stock: group.stock && !taken('stock') }))].slice(0, 10));
            }}>
            <option value="">Copy from another product</option>
            {copyFrom.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}
