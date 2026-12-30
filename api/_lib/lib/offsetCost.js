/**
 * What an offset job costs and what the customer pays.
 * frontend/src/utils/printingCostEngine.js holds the same sums for the Cost Calculator;
 * the test compares them.
 * Plates with tracing and the press run are rates for one side: two sides cost exactly twice as
 * much. Sheets, wastage, paper and finishing are the same for one or two sides.
 */
const REAM_SHEETS = 500;
const CATEGORIES = { 'Paper Sheet': 'paper_sheet', 'Art Paper': 'art_paper', 'Art Card': 'art_card', 'Box Board Card': 'box_board', 'Grey Back Duplex': 'grey_duplex', 'Every Card': 'every_card', 'Carbon Less': 'carbonless' };
const FINISHING = {
  lamination: 'Lamination', spotUv: 'Spot UV', dieCutting: 'Die Cutting', numbering: 'Numbering', perforation: 'Perforation', folding: 'Folding',
  creasing: 'Creasing', emboss: 'Emboss', deboss: 'Deboss', foil: 'Foil', stitching: 'Stitching', binding: 'Binding',
};
const RATES_KEY = 'calculator_rates';

const amount = (value) => Math.max(0, Number(value) || 0);
const toMm = (value, unit) => amount(value) * (unit === 'inch' ? 25.4 : 1);

/** Rates as the Paper Rates tab saves them: only known kinds of values, none below 0. */
function cleanRates(body) {
  const paper = {};
  Object.entries(body?.paper && typeof body.paper === 'object' ? body.paper : {}).slice(0, 300).forEach(([rowId, rate]) => {
    if (/^[a-z0-9_]{1,40}$/.test(rowId)) paper[rowId] = amount(rate);
  });
  const plates = {};
  [1, 2, 4].forEach((colours) => { plates[colours] = amount(body?.plates?.[colours]); });
  return { paper, plates, profitPct: Math.min(1000, amount(body?.profitPct)) };
}

function piecesPerSheet(form) {
  const width = toMm(form.sheetWidth, form.sheetUnit) - toMm(form.margin, form.sheetUnit) * 2;
  const height = toMm(form.sheetHeight, form.sheetUnit) - toMm(form.margin, form.sheetUnit) * 2;
  const w = toMm(form.printWidth || form.finishedWidth, form.unit);
  const h = toMm(form.printHeight || form.finishedHeight, form.unit);
  if (!(width > 0 && height > 0 && w > 0 && h > 0)) return 0;
  // A hair of tolerance, so that inches turned into millimetres do not lose a piece.
  const fit = (space, piece) => Math.floor(space / piece + 1e-4);
  return Math.max(fit(width, w) * fit(height, h), fit(width, h) * fit(height, w));
}

/** Sheets for a job. The number of printed sides never changes it. */
function sheetsNeeded(quantity, pieces, wastagePct) {
  // Without the tolerance 7% of 100 sheets would round up to 8.
  const up = (value) => Math.max(0, Math.ceil(value - 1e-9));
  const requiredSheets = pieces > 0 ? up(amount(quantity) / pieces) : 0;
  const wastageSheets = up(requiredSheets * amount(wastagePct) / 100);
  return { requiredSheets, wastageSheets, finalSheets: requiredSheets + wastageSheets };
}

function offsetCost(form) {
  const quantity = amount(form.quantity);
  const pieces = piecesPerSheet(form);
  const { requiredSheets, wastageSheets, finalSheets } = sheetsNeeded(quantity, pieces, form.wastagePct);
  const sides = String(form.sides) === '2' ? 2 : 1;
  const finishing = Object.keys(FINISHING).filter((key) => form.finishing?.[key]?.enabled).map((key) => ({
    name: FINISHING[key],
    cost: amount(form.finishing[key].amount) * (form.finishing[key].mode === 'fixed' ? 1 : quantity),
  }));
  const parts = {
    paper: (finalSheets / REAM_SHEETS) * amount(form.reamRate500),
    plates: amount(form.colourPlateCost) * sides,
    press: finalSheets * amount(form.machineCostPerSheet) * sides,
    labour: amount(form.labourCost),
    packing: amount(form.packingCost),
    delivery: amount(form.deliveryCost),
    other: amount(form.miscCost),
  };
  const total = Object.values(parts).reduce((sum, cost) => sum + cost, 0) + finishing.reduce((sum, { cost }) => sum + cost, 0);
  const customerRate = Math.round(total * (1 + amount(form.profitPct) / 100));
  return { pieces, requiredSheets, wastageSheets, finalSheets, parts, finishing, total, customerRate, customerPerPiece: quantity ? customerRate / quantity : 0 };
}

/** What an offset row of a print job was calculated for. No cost or profit is kept here: staff can read it. */
function offsetSpecs(row) {
  const raw = row && row.offset;
  if (!raw || typeof raw !== 'object' || !(amount(raw.per) > 0)) return {};
  const word = (value) => String(value ?? '').trim().slice(0, 40);
  return {
    offset: {
      ...Object.fromEntries(['per', 'quantity', 'width', 'height', 'cutWidth', 'cutHeight', 'wastage', 'margin'].map((key) => [key, amount(raw[key])])),
      unit: raw.unit === 'mm' ? 'mm' : 'inch',
      ...Object.fromEntries(['category', 'sheet', 'gsm', 'quality', 'colour', 'sides'].map((key) => [key, word(raw[key])])),
    },
  };
}

module.exports = { CATEGORIES, FINISHING, RATES_KEY, REAM_SHEETS, cleanRates, offsetCost, offsetSpecs, sheetsNeeded };
