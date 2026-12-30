/** The AI Agent's offset sums against the ones the Cost Calculator shows. */
const assert = require('node:assert/strict');
const { FINISHING, CATEGORIES, cleanRates, offsetCost, offsetSpecs, sheetsNeeded } = require('./offsetCost');

const { prepareJobLines } = require('./jobCosting');

(async () => {
  const engine = await import('../../../frontend/src/utils/printingCostEngine.js');
  assert.deepEqual(engine.FINISHING_PROCESSES.map(({ id, label }) => [id, label]), Object.entries(FINISHING));
  assert.deepEqual(engine.PAPER_CATEGORIES.map(({ id, label }) => [label, id]), Object.entries(CATEGORIES));

  const base = engine.defaultFullForm(engine.DEFAULT_REAM_RATES, engine.DEFAULT_COLOUR_PLATE_COSTS, 25);
  const jobs = [
    {},
    { quantity: 777, unit: 'mm', printWidth: 210, printHeight: 297, sides: '2', machineCostPerSheet: 1.5, wastagePct: 7.5 },
    { quantity: 5000, printWidth: 9, printHeight: 11.5, sheetWidth: 23, sheetHeight: 36, margin: 0.25, profitPct: 0 },
    { printWidth: 5, printHeight: 7.5, labourCost: 500, packingCost: 100, deliveryCost: 250, miscCost: 33, finishing: { ...base.finishing, lamination: { enabled: true, mode: 'perPiece', amount: 1.25 }, binding: { enabled: true, mode: 'fixed', amount: 900 } } },
    { printWidth: 90, printHeight: 90 },
  ];
  jobs.forEach((job) => {
    const form = { ...base, ...job };
    const shown = engine.calculateFullCost(form);
    const mine = offsetCost(form);
    assert.deepEqual(
      [mine.pieces, mine.finalSheets, mine.total, mine.customerRate, mine.customerPerPiece],
      [shown.piecesPerSheet, shown.finalSheets, shown.totalProductionCost, shown.customerRate, shown.customerPerPiece],
      JSON.stringify(job),
    );
  });
  // Two sides: printing costs twice as much, and nothing else changes.
  jobs.forEach((job) => {
    const one = engine.calculateFullCost({ ...base, machineCostPerSheet: 2, ...job, sides: '1' });
    const two = engine.calculateFullCost({ ...base, machineCostPerSheet: 2, ...job, sides: '2' });
    const printing = (result) => result.plateCost + result.printingCost;
    assert.equal(printing(two), printing(one) * 2);
    assert.equal(two.finalSheets, one.finalSheets);
    assert.equal(two.paperCost, one.paperCost);
    assert.ok(Math.abs(two.totalProductionCost - one.totalProductionCost - printing(one)) < 1e-6);
  });
  assert.deepEqual(sheetsNeeded(1000, 2, 5), { requiredSheets: 500, wastageSheets: 25, finalSheets: 525 });
  for (let count = 0; count <= 400; count += 1) for (const pct of [0, 5, 7, 7.5, 10, 14]) {
    assert.deepEqual(engine.sheetsNeeded(count, 1, pct), sheetsNeeded(count, 1, pct));
    assert.equal(sheetsNeeded(count, 1, pct).wastageSheets, Math.ceil((count * pct * 10) / 1000), `${count} sheets, ${pct}%`);
  }

  // Every chart row cuts its sheet into the number in its name, by the original or the composing size.
  engine.COMPOSING_SIZE_CHARTS.forEach((chart) => chart.rows.forEach((row) => [true, false].forEach((composing) => {
    const form = engine.applyComposingRow({ ...base, margin: 0.5 }, engine.DEFAULT_REAM_RATES, chart, row, composing);
    assert.equal(engine.calculateFullCost(form).piecesPerSheet, Number(row.size.split('/')[1]), `${row.size} ${composing}`);
    assert.equal(form.paperSizeId, chart.id);
  })));
  // The finished size is what is cut from the sheet, and a change of unit keeps the size.
  const a4 = engine.applyFinishedSize(engine.applyUnit(base, 'mm'), { finishedWidth: 210, finishedHeight: 297 });
  assert.equal(engine.calculateFullCost(a4).piecesPerSheet, 4);
  engine.COMPOSING_SIZE_CHARTS.forEach((chart) => chart.rows.forEach((row) => {
    let form = engine.applyComposingRow(base, engine.DEFAULT_REAM_RATES, chart, row, false);
    for (const unit of ['mm', 'inch', 'mm']) {
      form = engine.applyUnit(form, unit);
      assert.equal(engine.calculateFullCost(form).piecesPerSheet, Number(row.size.split('/')[1]));
    }
  }));
  // The price of a paper does not depend on what was picked before it.
  const pick = (form, paperSizeId, paperGsm) => engine.applyPaperSelection(form, engine.DEFAULT_REAM_RATES, { paperSizeId, paperGsm });
  assert.equal(pick(pick(base, '17x27', '55'), '23x36', '80').reamRate500, pick(base, '23x36', '80').reamRate500);
  // Rates saved before Art Paper and Art Card were added get these too, on every computer.
  const later = engine.ratesFromServer(cleanRates({ paper: { ps_23x36_55_n: 3200 }, plates: {}, profitPct: 0 }));
  [['art_paper', '105', 11110], ['art_paper', '113', 11951.5], ['art_paper', '128', 13541], ['art_paper', '150', 15867.5], ['art_paper', '170', 17985], ['art_card', '200', 21153], ['art_card', '210', 22214.5], ['art_card', '230', 24326.5], ['art_card', '250', 26444], ['art_card', '300', 31735], ['art_card', '350', 37020.5]].forEach(([paperCategory, paperGsm, rate]) => {
    const form = engine.applyPaperSelection(base, later.rates, { paperCategory, paperSizeId: '23x36', paperGsm, paperQuality: 'good' });
    assert.deepEqual([form.reamRate500, form.paperGsm, form.sheetWidth], [rate, paperGsm, 23]);
  });
  [['art_paper', '105', 7700], ['art_paper', '113', 8305], ['art_paper', '128', 9405], ['art_paper', '150', 11000], ['art_paper', '170', 12485], ['art_card', '200', 14685], ['art_card', '210', 15400], ['art_card', '230', 16885], ['art_card', '250', 18370], ['art_card', '300', 22000], ['art_card', '350', 25685]].forEach(([paperCategory, paperGsm, rate]) => {
    const form = engine.applyPaperSelection(base, later.rates, { paperCategory, paperSizeId: '20x30', paperGsm });
    assert.deepEqual([form.reamRate500, form.paperGsm, form.sheetWidth], [rate, paperGsm, 20]);
  });
  [['art_paper', '105', 10120], ['art_paper', '113', 10890], ['art_paper', '128', 12320], ['art_paper', '150', 14410], ['art_paper', '170', 16335], ['art_card', '200', 19250], ['art_card', '210', 20240], ['art_card', '230', 22165], ['art_card', '250', 24090], ['art_card', '300', 28875], ['art_card', '350', 33715]].forEach(([paperCategory, paperGsm, rate]) => {
    const form = engine.applyPaperSelection(base, later.rates, { paperCategory, paperSizeId: '25x36', paperGsm });
    assert.deepEqual([form.reamRate500, form.paperGsm, form.sheetWidth, form.sheetHeight], [rate, paperGsm, 25, 36]);
  });
  Object.entries({
    '20x30': { 200: 960, 210: 1010, 220: 1060, 230: 1100, 250: 1200, 270: 1300, 280: 1340, 300: 1440 },
    '23x36': { 200: 1320, 210: 1390, 220: 1460, 230: 1520, 250: 1660, 270: 1790, 280: 1850, 300: 1990 },
    '25x30': { 200: 1200, 210: 1260, 220: 1320, 230: 1380, 250: 1500, 270: 1620, 280: 1680, 300: 1800 },
    '25x36': { 200: 1440, 210: 1510, 220: 1580, 230: 1660, 250: 1800, 270: 1940, 280: 2020, 300: 2160 },
    '27x34': { 200: 1470, 210: 1540, 220: 1620, 230: 1690, 250: 1840 },
    '28x40': { 200: 1790, 210: 1880, 220: 1970, 230: 2060, 250: 2240 },
    '30x40': { 200: 1920, 210: 2020, 220: 2110, 230: 2210, 250: 2400 },
    '31x43': { 200: 2130, 210: 2240, 220: 2350, 230: 2450, 250: 2670 },
  }).forEach(([paperSizeId, byGsm]) => Object.entries(byGsm).forEach(([paperGsm, rate]) => {
    const form = engine.applyPaperSelection(base, later.rates, { paperCategory: 'box_board', paperSizeId, paperGsm });
    assert.deepEqual([form.reamRate500, form.paperGsm, `${form.sheetWidth}x${form.sheetHeight}`], [rate, paperGsm, paperSizeId]);
  }));
  Object.entries({
    '20x30': { 200: 1760, 210: 1850, 220: 1940, 230: 2020, 250: 2200, 270: 2380, 280: 2460, 300: 2640 },
    '23x36': { 200: 2430, 210: 2550, 220: 2670, 230: 2790, 250: 3040, 270: 3280, 280: 3400, 300: 3640 },
    '25x30': { 200: 2200, 210: 2310, 220: 2420, 230: 2530, 250: 2750, 270: 2970, 280: 3080, 300: 3300 },
    '25x36': { 200: 2640, 210: 2770, 220: 2900, 230: 3040, 250: 3300, 270: 3560, 280: 3700, 300: 3960 },
  }).forEach(([paperSizeId, byGsm]) => Object.entries(byGsm).forEach(([paperGsm, rate]) => {
    const form = engine.applyPaperSelection(base, later.rates, { paperCategory: 'grey_duplex', paperSizeId, paperGsm });
    assert.deepEqual([form.reamRate500, form.paperGsm, form.paperSizeId], [rate, paperGsm, paperSizeId]);
  }));
  // Every sheet in the list has its measurements, and no row is there twice.
  engine.DEFAULT_REAM_RATES.forEach((row) => assert.ok(engine.PAPER_SHEET_PRESETS.some((sheet) => sheet.id === row.sizeId), row.id));
  assert.equal(new Set(engine.DEFAULT_REAM_RATES.map((row) => row.id)).size, engine.DEFAULT_REAM_RATES.length);
  assert.ok(engine.DEFAULT_REAM_RATES.length <= 300, 'cleanRates keeps 300 rows');
  // No rate is said so, not counted as 0.
  assert.equal(engine.calculateFullCost({ ...base, reamRate500: 0 }).problem, 'Paper rate not set');
  assert.equal(engine.calculateFullCost(base).problem, '');
  // A saved costing opens with the total it was saved with, whatever the rates are now.
  const kept = { ...base, reamRate500: 6543, colourPlateCost: 2222 };
  assert.equal(
    engine.calculateFullCost(engine.savedCostingForm({ mode: 'full', form: kept }, engine.defaultFullForm())).totalProductionCost,
    engine.calculateFullCost(kept).totalProductionCost,
  );

  // Standard cuts fill the sheet exactly: 20x30/16 is 5 x 7.5.
  assert.equal(offsetCost({ ...base, ...jobs[3] }).pieces, 16);

  const saved = cleanRates({ paper: { ps_23x36_55_n: '3200', 'bad id': 5, x: -4 }, plates: { 1: 1300 }, profitPct: 30, more: 1 });
  assert.deepEqual(saved, { paper: { ps_23x36_55_n: 3200, x: 0 }, plates: { 1: 1300, 2: 0, 4: 0 }, profitPct: 30 });
  assert.equal(engine.ratesFromServer(saved).rates[0].rate500, 3200);
  assert.equal(engine.ratesFromServer(saved).rates[2].rate500, 4600);
  // A job row keeps what was calculated, not what it cost.
  const row = { offset: { per: 100, quantity: '200', unit: 'mm', sheet: '20x30', colourPlateCost: 3000, profitPct: 20 } };
  const { offset } = offsetSpecs(row);
  assert.deepEqual([offset.per, offset.quantity, offset.unit, offset.sheet, 'colourPlateCost' in offset, 'profitPct' in offset], [100, 200, 'mm', '20x30', false, false]);
  assert.deepEqual([offsetSpecs({}), offsetSpecs({ offset: 'x' })], [{}, {}]);
  const [{ costing }] = prepareJobLines([{ name: 'Flyer', quantity: 100, costing: { version: 2, services: [{ name: 'Offset printing', quantity: 1, rate: 500, ...row }] } }]);
  assert.equal(costing.services[0].offset.per, 100);
  console.log('offset cost ok');
})().catch((err) => { console.error(err); process.exit(1); });
