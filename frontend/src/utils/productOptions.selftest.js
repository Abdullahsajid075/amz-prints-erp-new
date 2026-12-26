import { createRequire } from 'node:module';
import { choicesFromText, copyGroups,
  defaultChoices, groupsForSave, groupsProblem, hasChoice, lineChoices, priceChoices, selectionFields, toggleChoice, emptyGroup,
} from './productOptions.js';
import { catalogFieldsForOrderLine } from './productImage.js';

const server = createRequire(import.meta.url)('../../../api/_lib/lib/productOptions.js');
const eq = (actual, expected, message) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

const choice = (id, price, name = id) => ({ id, name, price });
const size = { id: 'size', name: 'Size', type: 'buttons', required: true, full: true, stock: true, choices: [choice('s', 700), choice('xl', 900), choice('same', 0)] };
const print = { id: 'print', name: 'Print', type: 'select', required: true, full: false, stock: false, choices: [choice('front', 0), choice('both', 150.5)] };
const extras = { id: 'extras', name: 'Extras', type: 'check', required: false, full: false, stock: false, choices: [choice('gift', 50), choice('name', 100)] };
const groups = [size, print, extras];
const product = { id: 'p', name: 'Shirt', rate: 800, basePrice: 800, salePrice: 600, optionGroups: groups };

eq(defaultChoices(groups), ['s', 'front'], 'required groups start on their first choice');
eq(priceChoices(600, groups, ['s', 'front']), 700, 'full price replaces');
eq(priceChoices(600, groups, ['same', 'both', 'gift', 'name']), 900.5, 'blank full price keeps the base, extras add up');

// The screen and the server must agree on every combination.
[[], ['gift'], ['name', 'gift']].forEach((ticks) => size.choices.forEach((s) => print.choices.forEach((p) => {
  const ids = [s.id, p.id, ...ticks];
  const line = server.lineForSelection(product, ids);
  const screen = catalogFieldsForOrderLine(product, null, ids);
  eq([screen.name, screen.rate, screen.variationId, screen.variationName, screen.options],
    [line.name, line.rate, line.variationId, line.variationName, line.options], `same line for ${ids}`);
})));

eq(catalogFieldsForOrderLine(product).name, 'Shirt — s, front', 'first choices picked');
eq(catalogFieldsForOrderLine(product, size.choices[1]).name, 'Shirt — xl, front', 'a scanned size keeps the other first choices');
eq(catalogFieldsForOrderLine({ id: 'q', name: 'Mug', rate: 700, salePrice: 0, optionGroups: [] }).rate, 700, 'no variations, the price above');

eq(toggleChoice(size, ['s', 'front'], 'xl'), ['front', 'xl'], 'one choice at a time');
eq(toggleChoice(extras, ['s', 'gift'], 'name'), ['s', 'gift', 'name'], 'ticks add up');
eq(toggleChoice(extras, ['s', 'gift'], 'gift'), ['s'], 'tick removed');
eq(toggleChoice({ ...extras, required: true }, ['s', 'gift'], 'gift'), ['s', 'gift'], 'a required tick stays');
eq(toggleChoice({ ...print, required: false }, ['s', 'both'], ''), ['s'], 'optional choice cleared');
eq(toggleChoice(size, ['s'], 's'), ['s'], 'required choice stays');

eq(lineChoices({ variationId: 'v1' }), ['v1'], 'old line');
eq(lineChoices(selectionFields(product, ['xl', 'both'])), ['xl', 'both'], 'new line');
eq([hasChoice(product), hasChoice({ optionGroups: [{ ...print, choices: [choice('one', 5)] }] }), hasChoice({})], [true, false, false], 'who is asked');

eq(groupsProblem([emptyGroup('')]).includes('name'), true, 'group name asked');
eq(groupsProblem([emptyGroup('Size')]), 'Size: add at least one choice.', 'choice asked');
eq(groupsForSave([{ ...emptyGroup('Size', ['A4', '']) }])[0].choices.map((c) => [c.name, c.price]), [['A4', 0]], 'blank rows dropped');
eq(server.groupsFromRows(server.rowsFromGroups(groupsForSave(groups))).map((g) => [g.name, g.type, g.required, g.full, g.stock, g.choices.length]),
  groups.map((g) => [g.name, g.type, g.required, g.full, g.stock, g.choices.length]), 'saved and read back');

eq(choicesFromText(' Small, Medium;Large\n,XL ').map((c) => c.name), ['Small', 'Medium', 'Large', 'XL'], 'many choices typed at once');
const colours = { ...emptyGroup('Colour', ['Red', 'My own', 'Blue']), type: 'color' };
colours.choices[2].color = '#010203';
eq(groupsForSave([colours])[0].choices.map((c) => c.color), ['#d32f2f', '', '#010203'], 'colour by name, or the one picked');
const copied = copyGroups(groups);
eq(copied.map((g) => g.choices.map((c) => c.name)), groups.map((g) => g.choices.map((c) => c.name)), 'copied choices');
eq(copied.flatMap((g) => [g.id, ...g.choices.map((c) => c.id)]).some((id) => groups.some((g) => g.id === id || g.choices.some((c) => c.id === id))), false, 'copies have ids of their own');
console.log('productOptions ok');
