/**
 * Product variations on the screen: groups such as "Size", each with choices.
 * The same sums run on the server in api/_lib/lib/productOptions.js.
 */

export const OPTION_TYPES = [
  { value: 'select', label: 'Drop-down' },
  { value: 'list', label: 'List' },
  { value: 'buttons', label: 'Buttons' },
  { value: 'color', label: 'Colours' },
  { value: 'check', label: 'Tick marks (many)' },
];

const newId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const emptyChoice = (name = '') => ({ id: newId('c'), name, price: '', size: '', color: '', material: '', sku: '', image: '', stock: 0 });

export const emptyGroup = (name = '', choices = ['']) => ({
  id: newId('g'), name, type: 'select', required: true, full: false, stock: false, choices: choices.map(emptyChoice),
});

const COLOURS = {
  black: '#1f1f1f', white: '#ffffff', grey: '#8a8a8a', gray: '#8a8a8a', silver: '#c0c0c0', red: '#d32f2f', maroon: '#7b1c2e', orange: '#f57c00',
  yellow: '#fbc02d', golden: '#c9a227', gold: '#c9a227', green: '#2e7d32', blue: '#1565c0', navy: '#1b2a4e', 'sky blue': '#64b5f6',
  purple: '#6a1b9a', pink: '#ec6fa3', brown: '#6d4c41', beige: '#e8dcc4', cream: '#f6efdc',
};

/** The colour of a choice as #rrggbb: the one picked, or the one its name says. */
export function choiceColour(choice) {
  if (/^#[0-9a-f]{6}$/i.test(choice.color || '')) return choice.color;
  return COLOURS[String(choice.name || '').trim().toLowerCase()] || '';
}

/** "Small, Medium, Large" typed or pasted at once becomes three choices. */
export function choicesFromText(text) {
  return String(text || '').split(/[,;\n]+/).map((name) => name.trim()).filter(Boolean).map((name) => emptyChoice(name));
}

/** Another product's variations with ids of their own. Stock and barcodes stay with that product. */
export function copyGroups(groups = []) {
  return groups.map((group) => ({
    ...group, id: newId('g'), choices: group.choices.map((choice) => ({ ...choice, id: newId('c'), sku: '', stock: 0 })),
  }));
}

export function defaultChoices(groups = []) {
  return groups.filter((group) => group.required && group.choices.length).map((group) => group.choices[0].id);
}

export function priceChoices(base, groups = [], ids = []) {
  let price = Number(base) || 0;
  let extra = 0;
  groups.forEach((group) => group.choices.forEach((choice) => {
    if (!ids.includes(choice.id)) return;
    const amount = Number(choice.price) || 0;
    if (!group.full) extra += amount;
    else if (amount > 0) price = amount;
  }));
  return Math.round((price + extra) * 100) / 100;
}

/** The price before variations: the discount price when there is one. */
export function basePrice(product = {}) {
  const sale = Number(product.salePrice || product.sale_price || 0);
  return sale > 0 ? sale : Number(product.rate ?? product.basePrice ?? 0) || 0;
}

/** The ids after tapping a choice. A tick can be added or removed; the other kinds hold one choice. */
export function toggleChoice(group, ids, choiceId) {
  const others = ids.filter((id) => !group.choices.some((choice) => choice.id === id));
  const own = ids.filter((id) => !others.includes(id));
  if (group.type === 'check') {
    const next = own.includes(choiceId) ? own.filter((id) => id !== choiceId) : [...own, choiceId];
    return group.required && !next.length ? ids : [...others, ...next];
  }
  if (!choiceId || (!group.required && own.includes(choiceId))) return group.required ? ids : others;
  return [...others, choiceId];
}

/** The choices on a saved order line. Lines from before groups hold one variationId. */
export function lineChoices(line = {}) {
  if (Array.isArray(line.options) && line.options.length) return line.options.map((option) => String(option.id));
  return line.variationId ? [String(line.variationId)] : [];
}

/** True when staff must be asked, because there is more than one way to sell the product. */
export function hasChoice(product) {
  return (product?.optionGroups || []).some((group) => !group.required || group.choices.length > 1);
}

/** The photo of the first chosen variation that has one. */
export function choiceImage(product, ids) {
  return (product.optionGroups || []).flatMap((group) => group.choices).find((choice) => ids.includes(choice.id) && choice.image)?.image || '';
}

/** Name, price and stock id of an order line for these choices. */
export function selectionFields(product, ids) {
  const groups = product.optionGroups || [];
  const picked = groups.flatMap((group) => group.choices.filter((choice) => ids.includes(choice.id)).map((choice) => ({ group, choice })));
  const stock = picked.find((item) => item.group.stock)?.choice;
  return {
    variationId: stock?.id || '',
    variationName: picked.map((item) => item.choice.name).join(', '),
    options: picked.map(({ group, choice }) => ({ id: choice.id, group: group.name, name: choice.name })),
    rate: priceChoices(basePrice(product), groups, picked.map((item) => item.choice.id)),
    stock,
  };
}

/** What stops the product from being saved, or ''. The server checks the same things again. */
export function groupsProblem(groups = []) {
  for (const group of groups) {
    const name = String(group.name || '').trim();
    if (!name) return 'Write a name for every variation, such as Size.';
    if (!group.choices.some((choice) => String(choice.name || '').trim())) return `${name}: add at least one choice.`;
    const unnamed = group.choices.find((choice) => !String(choice.name || '').trim() && (Number(choice.price) > 0 || choice.sku));
    if (unnamed) return `${name}: write a name for every choice.`;
  }
  return '';
}

/** Rows left empty are dropped, so "add choice" can be pressed once too often. */
export function groupsForSave(groups = []) {
  return groups.map((group) => ({
    ...group,
    name: group.name.trim(),
    choices: group.choices.filter((choice) => String(choice.name || '').trim())
      .map((choice) => ({ ...choice, color: group.type === 'color' ? choiceColour(choice) : choice.color, name: choice.name.trim(), price: Number(choice.price) || 0, stock: Number(choice.stock) || 0 })),
  }));
}
