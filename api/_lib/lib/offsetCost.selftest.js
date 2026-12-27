/** The AI Agent's offset sums against the ones the Cost Calculator shows. */
const assert = require('node:assert/strict');
const { FINISHING, CATEGORIES, cleanRates, offsetCost } = require('./offsetCost');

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
  // Standard cuts fill the sheet exactly: 20x30/16 is 5 x 7.5.
  assert.equal(offsetCost({ ...base, ...jobs[3] }).pieces, 16);

  const saved = cleanRates({ paper: { ps_23x36_55_n: '3200', 'bad id': 5, x: -4 }, plates: { 1: 1300 }, profitPct: 30, more: 1 });
  assert.deepEqual(saved, { paper: { ps_23x36_55_n: 3200, x: 0 }, plates: { 1: 1300, 2: 0, 4: 0 }, profitPct: 30 });
  assert.equal(engine.ratesFromServer(saved).rates[0].rate500, 3200);
  assert.equal(engine.ratesFromServer(saved).rates[2].rate500, 4600);
  console.log('offset cost ok');
})().catch((err) => { console.error(err); process.exit(1); });
