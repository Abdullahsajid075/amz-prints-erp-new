/**
 * Internal printing production cost engine.
 * api/_lib/lib/offsetCost.js holds the same sums for the AI Agent; its test compares them.
 * All dimensions normalized to mm for area math.
 *
 * Paper cost: (sheets / 500) × ream rate (price of 500 sheets).
 * Printing (plates with tracing, and the press run) is a rate for one side: two sides cost
 * exactly twice as much. Sheets, wastage, paper and finishing are the same for one or two sides.
 */

export const REAM_SHEETS = 500;
export const RATES_STORAGE_KEY = 'amz_paper_ream_rates_v1';
export const COLOUR_PLATE_STORAGE_KEY = 'amz_colour_plate_costs_v1';

export const PAPER_CATEGORIES = [
  { id: 'paper_sheet', label: 'Paper Sheet' },
  { id: 'art_paper', label: 'Art Paper' },
  { id: 'art_card', label: 'Art Card' },
  { id: 'box_board', label: 'Box Board Card' },
  { id: 'grey_duplex', label: 'Grey Back Duplex' },
  { id: 'every_card', label: 'Every Card' },
  { id: 'carbonless', label: 'Carbon Less' },
];

export const PAPER_QUALITIES = [
  { id: 'normal', label: 'Normal' },
  { id: 'good', label: 'Good' },
];

/** Default ream rates from shop price list (Rs per 500 sheets). Editable in calculator Rates tab. */
export const DEFAULT_REAM_RATES = [
  // Paper Sheet 23 × 36
  { id: 'ps_23x36_55_n', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '55', quality: 'normal', rate500: 3100 },
  { id: 'ps_23x36_55_g', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '55', quality: 'good', rate500: 0 },
  { id: 'ps_23x36_68_n', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '68', quality: 'normal', rate500: 4600 },
  { id: 'ps_23x36_68_g', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '68', quality: 'good', rate500: 5500 },
  { id: 'ps_23x36_70_n', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '70', quality: 'normal', rate500: 8500 },
  { id: 'ps_23x36_70_g', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '70', quality: 'good', rate500: 7800 },
  { id: 'ps_23x36_80_n', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '80', quality: 'normal', rate500: 10000 },
  { id: 'ps_23x36_80_g', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '80', quality: 'good', rate500: 9000 },
  { id: 'ps_23x36_100_n', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '100', quality: 'normal', rate500: 12000 },
  { id: 'ps_23x36_100_g', category: 'paper_sheet', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '100', quality: 'good', rate500: 11000 },

  // Box Board Card
  { id: 'bb_22x28_r_n', category: 'box_board', sizeId: '22x28', sizeLabel: '22 × 28 in', gsm: 'R', quality: 'normal', rate500: 0 },
  { id: 'bb_22x28_r_g', category: 'box_board', sizeId: '22x28', sizeLabel: '22 × 28 in', gsm: 'R', quality: 'good', rate500: 2100 },
  { id: 'bb_25x30_r_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: 'R', quality: 'normal', rate500: 0 },
  { id: 'bb_25x30_r_g', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: 'R', quality: 'good', rate500: 2500 },

  // Paper Sheet 20 × 30
  { id: 'ps_20x30_55_n', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '55', quality: 'normal', rate500: 2600 },
  { id: 'ps_20x30_55_g', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '55', quality: 'good', rate500: 0 },
  { id: 'ps_20x30_68_n', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '68', quality: 'normal', rate500: 3400 },
  { id: 'ps_20x30_68_g', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '68', quality: 'good', rate500: 3700 },
  { id: 'ps_20x30_70_n', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '70', quality: 'normal', rate500: 6500 },
  { id: 'ps_20x30_70_g', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '70', quality: 'good', rate500: 5800 },
  { id: 'ps_20x30_80_n', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '80', quality: 'normal', rate500: 7600 },
  { id: 'ps_20x30_80_g', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '80', quality: 'good', rate500: 0 },
  { id: 'ps_20x30_100_n', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '100', quality: 'normal', rate500: 9000 },
  { id: 'ps_20x30_100_g', category: 'paper_sheet', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '100', quality: 'good', rate500: 0 },

  // Every Card 22 × 25
  { id: 'ec_22x25_r_n', category: 'every_card', sizeId: '22x25', sizeLabel: '22 × 25 in', gsm: 'R', quality: 'normal', rate500: 0 },
  { id: 'ec_22x25_r_g', category: 'every_card', sizeId: '22x25', sizeLabel: '22 × 25 in', gsm: 'R', quality: 'good', rate500: 2600 },

  // Carbon Less 22 × 25
  { id: 'cl_22x25_r_n', category: 'carbonless', sizeId: '22x25', sizeLabel: '22 × 25 in', gsm: 'R', quality: 'normal', rate500: 3200 },
  { id: 'cl_22x25_r_g', category: 'carbonless', sizeId: '22x25', sizeLabel: '22 × 25 in', gsm: 'R', quality: 'good', rate500: 3400 },

  // Paper Sheet 17 × 27 (Good rates)
  { id: 'ps_17x27_55_n', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '55', quality: 'normal', rate500: 0 },
  { id: 'ps_17x27_55_g', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '55', quality: 'good', rate500: 1800 },
  { id: 'ps_17x27_68_n', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '68', quality: 'normal', rate500: 0 },
  { id: 'ps_17x27_68_g', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '68', quality: 'good', rate500: 2600 },
  { id: 'ps_17x27_70_n', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '70', quality: 'normal', rate500: 0 },
  { id: 'ps_17x27_70_g', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '70', quality: 'good', rate500: 5200 },
  { id: 'ps_17x27_80_n', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '80', quality: 'normal', rate500: 0 },
  { id: 'ps_17x27_80_g', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '80', quality: 'good', rate500: 5600 },
  { id: 'ps_17x27_100_n', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '100', quality: 'normal', rate500: 0 },
  { id: 'ps_17x27_100_g', category: 'paper_sheet', sizeId: '17x27', sizeLabel: '17 × 27 in', gsm: '100', quality: 'good', rate500: 7000 },

  // Art Paper and Art Card, price list of 2026-12-30 plus 10% for market changes, as asked. One quality.
  { id: 'ap_23x36_105_n', category: 'art_paper', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '105', quality: 'normal', rate500: 11110 },
  { id: 'ap_23x36_113_n', category: 'art_paper', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '113', quality: 'normal', rate500: 11951.5 },
  { id: 'ap_23x36_128_n', category: 'art_paper', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '128', quality: 'normal', rate500: 13541 },
  { id: 'ap_23x36_150_n', category: 'art_paper', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '150', quality: 'normal', rate500: 15867.5 },
  { id: 'ap_23x36_170_n', category: 'art_paper', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '170', quality: 'normal', rate500: 17985 },
  { id: 'ac_23x36_200_n', category: 'art_card', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '200', quality: 'normal', rate500: 21153 },
  { id: 'ac_23x36_210_n', category: 'art_card', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '210', quality: 'normal', rate500: 22214.5 },
  { id: 'ac_23x36_230_n', category: 'art_card', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '230', quality: 'normal', rate500: 24326.5 },
  { id: 'ac_23x36_250_n', category: 'art_card', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '250', quality: 'normal', rate500: 26444 },
  { id: 'ac_23x36_300_n', category: 'art_card', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '300', quality: 'normal', rate500: 31735 },
  { id: 'ac_23x36_350_n', category: 'art_card', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '350', quality: 'normal', rate500: 37020.5 },
  { id: 'ap_20x30_105_n', category: 'art_paper', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '105', quality: 'normal', rate500: 7700 },
  { id: 'ap_20x30_113_n', category: 'art_paper', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '113', quality: 'normal', rate500: 8305 },
  { id: 'ap_20x30_128_n', category: 'art_paper', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '128', quality: 'normal', rate500: 9405 },
  { id: 'ap_20x30_150_n', category: 'art_paper', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '150', quality: 'normal', rate500: 11000 },
  { id: 'ap_20x30_170_n', category: 'art_paper', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '170', quality: 'normal', rate500: 12485 },
  { id: 'ac_20x30_200_n', category: 'art_card', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '200', quality: 'normal', rate500: 14685 },
  { id: 'ac_20x30_210_n', category: 'art_card', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '210', quality: 'normal', rate500: 15400 },
  { id: 'ac_20x30_230_n', category: 'art_card', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '230', quality: 'normal', rate500: 16885 },
  { id: 'ac_20x30_250_n', category: 'art_card', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '250', quality: 'normal', rate500: 18370 },
  { id: 'ac_20x30_300_n', category: 'art_card', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '300', quality: 'normal', rate500: 22000 },
  { id: 'ac_20x30_350_n', category: 'art_card', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '350', quality: 'normal', rate500: 25685 },
  { id: 'ap_25x36_105_n', category: 'art_paper', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '105', quality: 'normal', rate500: 10120 },
  { id: 'ap_25x36_113_n', category: 'art_paper', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '113', quality: 'normal', rate500: 10890 },
  { id: 'ap_25x36_128_n', category: 'art_paper', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '128', quality: 'normal', rate500: 12320 },
  { id: 'ap_25x36_150_n', category: 'art_paper', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '150', quality: 'normal', rate500: 14410 },
  { id: 'ap_25x36_170_n', category: 'art_paper', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '170', quality: 'normal', rate500: 16335 },
  { id: 'ac_25x36_200_n', category: 'art_card', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '200', quality: 'normal', rate500: 19250 },
  { id: 'ac_25x36_210_n', category: 'art_card', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '210', quality: 'normal', rate500: 20240 },
  { id: 'ac_25x36_230_n', category: 'art_card', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '230', quality: 'normal', rate500: 22165 },
  { id: 'ac_25x36_250_n', category: 'art_card', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '250', quality: 'normal', rate500: 24090 },
  { id: 'ac_25x36_300_n', category: 'art_card', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '300', quality: 'normal', rate500: 28875 },
  { id: 'ac_25x36_350_n', category: 'art_card', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '350', quality: 'normal', rate500: 33715 },

  // Box Board by gsm, price list of 2026-12-30 as given, without the 10%.
  { id: 'bb_20x30_200_n', category: 'box_board', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '200', quality: 'normal', rate500: 960 },
  { id: 'bb_20x30_210_n', category: 'box_board', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '210', quality: 'normal', rate500: 1010 },
  { id: 'bb_20x30_220_n', category: 'box_board', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '220', quality: 'normal', rate500: 1060 },
  { id: 'bb_20x30_230_n', category: 'box_board', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '230', quality: 'normal', rate500: 1100 },
  { id: 'bb_20x30_250_n', category: 'box_board', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '250', quality: 'normal', rate500: 1200 },
  { id: 'bb_20x30_270_n', category: 'box_board', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '270', quality: 'normal', rate500: 1300 },
  { id: 'bb_20x30_280_n', category: 'box_board', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '280', quality: 'normal', rate500: 1340 },
  { id: 'bb_20x30_300_n', category: 'box_board', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '300', quality: 'normal', rate500: 1440 },
  { id: 'bb_23x36_200_n', category: 'box_board', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '200', quality: 'normal', rate500: 1320 },
  { id: 'bb_23x36_210_n', category: 'box_board', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '210', quality: 'normal', rate500: 1390 },
  { id: 'bb_23x36_220_n', category: 'box_board', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '220', quality: 'normal', rate500: 1460 },
  { id: 'bb_23x36_230_n', category: 'box_board', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '230', quality: 'normal', rate500: 1520 },
  { id: 'bb_23x36_250_n', category: 'box_board', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '250', quality: 'normal', rate500: 1660 },
  { id: 'bb_23x36_270_n', category: 'box_board', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '270', quality: 'normal', rate500: 1790 },
  { id: 'bb_23x36_280_n', category: 'box_board', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '280', quality: 'normal', rate500: 1850 },
  { id: 'bb_23x36_300_n', category: 'box_board', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '300', quality: 'normal', rate500: 1990 },
  { id: 'bb_25x30_200_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '200', quality: 'normal', rate500: 1200 },
  { id: 'bb_25x30_210_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '210', quality: 'normal', rate500: 1260 },
  { id: 'bb_25x30_220_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '220', quality: 'normal', rate500: 1320 },
  { id: 'bb_25x30_230_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '230', quality: 'normal', rate500: 1380 },
  { id: 'bb_25x30_250_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '250', quality: 'normal', rate500: 1500 },
  { id: 'bb_25x30_270_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '270', quality: 'normal', rate500: 1620 },
  { id: 'bb_25x30_280_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '280', quality: 'normal', rate500: 1680 },
  { id: 'bb_25x30_300_n', category: 'box_board', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '300', quality: 'normal', rate500: 1800 },
  { id: 'bb_25x36_200_n', category: 'box_board', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '200', quality: 'normal', rate500: 1440 },
  { id: 'bb_25x36_210_n', category: 'box_board', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '210', quality: 'normal', rate500: 1510 },
  { id: 'bb_25x36_220_n', category: 'box_board', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '220', quality: 'normal', rate500: 1580 },
  { id: 'bb_25x36_230_n', category: 'box_board', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '230', quality: 'normal', rate500: 1660 },
  { id: 'bb_25x36_250_n', category: 'box_board', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '250', quality: 'normal', rate500: 1800 },
  { id: 'bb_25x36_270_n', category: 'box_board', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '270', quality: 'normal', rate500: 1940 },
  { id: 'bb_25x36_280_n', category: 'box_board', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '280', quality: 'normal', rate500: 2020 },
  { id: 'bb_25x36_300_n', category: 'box_board', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '300', quality: 'normal', rate500: 2160 },
  { id: 'bb_27x34_200_n', category: 'box_board', sizeId: '27x34', sizeLabel: '27 × 34 in', gsm: '200', quality: 'normal', rate500: 1470 },
  { id: 'bb_27x34_210_n', category: 'box_board', sizeId: '27x34', sizeLabel: '27 × 34 in', gsm: '210', quality: 'normal', rate500: 1540 },
  { id: 'bb_27x34_220_n', category: 'box_board', sizeId: '27x34', sizeLabel: '27 × 34 in', gsm: '220', quality: 'normal', rate500: 1620 },
  { id: 'bb_27x34_230_n', category: 'box_board', sizeId: '27x34', sizeLabel: '27 × 34 in', gsm: '230', quality: 'normal', rate500: 1690 },
  { id: 'bb_27x34_250_n', category: 'box_board', sizeId: '27x34', sizeLabel: '27 × 34 in', gsm: '250', quality: 'normal', rate500: 1840 },
  { id: 'bb_28x40_200_n', category: 'box_board', sizeId: '28x40', sizeLabel: '28 × 40 in', gsm: '200', quality: 'normal', rate500: 1790 },
  { id: 'bb_28x40_210_n', category: 'box_board', sizeId: '28x40', sizeLabel: '28 × 40 in', gsm: '210', quality: 'normal', rate500: 1880 },
  { id: 'bb_28x40_220_n', category: 'box_board', sizeId: '28x40', sizeLabel: '28 × 40 in', gsm: '220', quality: 'normal', rate500: 1970 },
  { id: 'bb_28x40_230_n', category: 'box_board', sizeId: '28x40', sizeLabel: '28 × 40 in', gsm: '230', quality: 'normal', rate500: 2060 },
  { id: 'bb_28x40_250_n', category: 'box_board', sizeId: '28x40', sizeLabel: '28 × 40 in', gsm: '250', quality: 'normal', rate500: 2240 },
  { id: 'bb_30x40_200_n', category: 'box_board', sizeId: '30x40', sizeLabel: '30 × 40 in', gsm: '200', quality: 'normal', rate500: 1920 },
  { id: 'bb_30x40_210_n', category: 'box_board', sizeId: '30x40', sizeLabel: '30 × 40 in', gsm: '210', quality: 'normal', rate500: 2020 },
  { id: 'bb_30x40_220_n', category: 'box_board', sizeId: '30x40', sizeLabel: '30 × 40 in', gsm: '220', quality: 'normal', rate500: 2110 },
  { id: 'bb_30x40_230_n', category: 'box_board', sizeId: '30x40', sizeLabel: '30 × 40 in', gsm: '230', quality: 'normal', rate500: 2210 },
  { id: 'bb_30x40_250_n', category: 'box_board', sizeId: '30x40', sizeLabel: '30 × 40 in', gsm: '250', quality: 'normal', rate500: 2400 },
  { id: 'bb_31x43_200_n', category: 'box_board', sizeId: '31x43', sizeLabel: '31 × 43 in', gsm: '200', quality: 'normal', rate500: 2130 },
  { id: 'bb_31x43_210_n', category: 'box_board', sizeId: '31x43', sizeLabel: '31 × 43 in', gsm: '210', quality: 'normal', rate500: 2240 },
  { id: 'bb_31x43_220_n', category: 'box_board', sizeId: '31x43', sizeLabel: '31 × 43 in', gsm: '220', quality: 'normal', rate500: 2350 },
  { id: 'bb_31x43_230_n', category: 'box_board', sizeId: '31x43', sizeLabel: '31 × 43 in', gsm: '230', quality: 'normal', rate500: 2450 },
  { id: 'bb_31x43_250_n', category: 'box_board', sizeId: '31x43', sizeLabel: '31 × 43 in', gsm: '250', quality: 'normal', rate500: 2670 },

  // Grey Back Duplex, estimated rates of 2026-12-30 as given, without the 10%.
  { id: 'gd_20x30_200_n', category: 'grey_duplex', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '200', quality: 'normal', rate500: 1760 },
  { id: 'gd_20x30_210_n', category: 'grey_duplex', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '210', quality: 'normal', rate500: 1850 },
  { id: 'gd_20x30_220_n', category: 'grey_duplex', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '220', quality: 'normal', rate500: 1940 },
  { id: 'gd_20x30_230_n', category: 'grey_duplex', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '230', quality: 'normal', rate500: 2020 },
  { id: 'gd_20x30_250_n', category: 'grey_duplex', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '250', quality: 'normal', rate500: 2200 },
  { id: 'gd_20x30_270_n', category: 'grey_duplex', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '270', quality: 'normal', rate500: 2380 },
  { id: 'gd_20x30_280_n', category: 'grey_duplex', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '280', quality: 'normal', rate500: 2460 },
  { id: 'gd_20x30_300_n', category: 'grey_duplex', sizeId: '20x30', sizeLabel: '20 × 30 in', gsm: '300', quality: 'normal', rate500: 2640 },
  { id: 'gd_23x36_200_n', category: 'grey_duplex', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '200', quality: 'normal', rate500: 2430 },
  { id: 'gd_23x36_210_n', category: 'grey_duplex', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '210', quality: 'normal', rate500: 2550 },
  { id: 'gd_23x36_220_n', category: 'grey_duplex', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '220', quality: 'normal', rate500: 2670 },
  { id: 'gd_23x36_230_n', category: 'grey_duplex', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '230', quality: 'normal', rate500: 2790 },
  { id: 'gd_23x36_250_n', category: 'grey_duplex', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '250', quality: 'normal', rate500: 3040 },
  { id: 'gd_23x36_270_n', category: 'grey_duplex', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '270', quality: 'normal', rate500: 3280 },
  { id: 'gd_23x36_280_n', category: 'grey_duplex', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '280', quality: 'normal', rate500: 3400 },
  { id: 'gd_23x36_300_n', category: 'grey_duplex', sizeId: '23x36', sizeLabel: '23 × 36 in', gsm: '300', quality: 'normal', rate500: 3640 },
  { id: 'gd_25x30_200_n', category: 'grey_duplex', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '200', quality: 'normal', rate500: 2200 },
  { id: 'gd_25x30_210_n', category: 'grey_duplex', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '210', quality: 'normal', rate500: 2310 },
  { id: 'gd_25x30_220_n', category: 'grey_duplex', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '220', quality: 'normal', rate500: 2420 },
  { id: 'gd_25x30_230_n', category: 'grey_duplex', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '230', quality: 'normal', rate500: 2530 },
  { id: 'gd_25x30_250_n', category: 'grey_duplex', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '250', quality: 'normal', rate500: 2750 },
  { id: 'gd_25x30_270_n', category: 'grey_duplex', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '270', quality: 'normal', rate500: 2970 },
  { id: 'gd_25x30_280_n', category: 'grey_duplex', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '280', quality: 'normal', rate500: 3080 },
  { id: 'gd_25x30_300_n', category: 'grey_duplex', sizeId: '25x30', sizeLabel: '25 × 30 in', gsm: '300', quality: 'normal', rate500: 3300 },
  { id: 'gd_25x36_200_n', category: 'grey_duplex', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '200', quality: 'normal', rate500: 2640 },
  { id: 'gd_25x36_210_n', category: 'grey_duplex', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '210', quality: 'normal', rate500: 2770 },
  { id: 'gd_25x36_220_n', category: 'grey_duplex', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '220', quality: 'normal', rate500: 2900 },
  { id: 'gd_25x36_230_n', category: 'grey_duplex', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '230', quality: 'normal', rate500: 3040 },
  { id: 'gd_25x36_250_n', category: 'grey_duplex', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '250', quality: 'normal', rate500: 3300 },
  { id: 'gd_25x36_270_n', category: 'grey_duplex', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '270', quality: 'normal', rate500: 3560 },
  { id: 'gd_25x36_280_n', category: 'grey_duplex', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '280', quality: 'normal', rate500: 3700 },
  { id: 'gd_25x36_300_n', category: 'grey_duplex', sizeId: '25x36', sizeLabel: '25 × 36 in', gsm: '300', quality: 'normal', rate500: 3960 },

  // The sheets of the Ivory and Carbonless composing charts. No price given yet.
  { id: 'ec_22x28_r_n', category: 'every_card', sizeId: '22x28', sizeLabel: '22 × 28 in', gsm: 'R', quality: 'normal', rate500: 0 },
  { id: 'ec_22x28_r_g', category: 'every_card', sizeId: '22x28', sizeLabel: '22 × 28 in', gsm: 'R', quality: 'good', rate500: 0 },
  { id: 'cl_17x24_r_n', category: 'carbonless', sizeId: '17x24', sizeLabel: '17 × 24 in', gsm: 'R', quality: 'normal', rate500: 0 },
  { id: 'cl_17x24_r_g', category: 'carbonless', sizeId: '17x24', sizeLabel: '17 × 24 in', gsm: 'R', quality: 'good', rate500: 0 },
];

/** Printing plates + tracing for one side, by colour (Rs total, not per plate). */
export const DEFAULT_COLOUR_PLATE_COSTS = {
  1: 1200,
  2: 2000,
  4: 3000,
};

export const PAPER_SHEET_PRESETS = [
  { id: '17x27', label: '17 × 27 in', w: 17, h: 27, unit: 'inch' },
  { id: '20x30', label: '20 × 30 in', w: 20, h: 30, unit: 'inch' },
  { id: '22x25', label: '22 × 25 in', w: 22, h: 25, unit: 'inch' },
  { id: '22x28', label: '22 × 28 in', w: 22, h: 28, unit: 'inch' },
  { id: '17x24', label: 'Carbonless 17 × 24 in', w: 17, h: 24, unit: 'inch' },
  { id: '25x30', label: 'Boxboard 25 × 30 in', w: 25, h: 30, unit: 'inch' },
  { id: '23x36', label: '23 × 36 in', w: 23, h: 36, unit: 'inch' },
  { id: '25x36', label: '25 × 36 in', w: 25, h: 36, unit: 'inch' },
  { id: '27x34', label: '27 × 34 in', w: 27, h: 34, unit: 'inch' },
  { id: '28x40', label: '28 × 40 in', w: 28, h: 40, unit: 'inch' },
  { id: '30x40', label: '30 × 40 in', w: 30, h: 40, unit: 'inch' },
  { id: '31x43', label: '31 × 43 in', w: 31, h: 43, unit: 'inch' },
  { id: 'A1', label: 'A1 (594 × 841 mm)', w: 594, h: 841, unit: 'mm' },
  { id: 'A2', label: 'A2 (420 × 594 mm)', w: 420, h: 594, unit: 'mm' },
  { id: 'A3', label: 'A3 (297 × 420 mm)', w: 297, h: 420, unit: 'mm' },
  { id: 'A4', label: 'A4 (210 × 297 mm)', w: 210, h: 297, unit: 'mm' },
  { id: 'custom', label: 'Custom', w: 0, h: 0, unit: 'inch' },
];

export function loadReamRates() {
  try {
    const raw = localStorage.getItem(RATES_STORAGE_KEY);
    if (!raw) return DEFAULT_REAM_RATES.map((r) => ({ ...r }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.length) return DEFAULT_REAM_RATES.map((r) => ({ ...r }));
    // Merge saved rates onto defaults so new catalog rows appear after updates
    const byId = Object.fromEntries(parsed.map((r) => [r.id, r]));
    return DEFAULT_REAM_RATES.map((def) => {
      const saved = byId[def.id];
      if (!saved) return { ...def };
      return { ...def, rate500: Number(saved.rate500) || 0 };
    });
  } catch {
    return DEFAULT_REAM_RATES.map((r) => ({ ...r }));
  }
}

export function saveReamRates(rates) {
  const list = Array.isArray(rates) ? rates : [];
  localStorage.setItem(RATES_STORAGE_KEY, JSON.stringify(list));
  return list;
}

export function resetReamRates() {
  localStorage.removeItem(RATES_STORAGE_KEY);
  return DEFAULT_REAM_RATES.map((r) => ({ ...r }));
}

export function loadColourPlateCosts() {
  try {
    const raw = localStorage.getItem(COLOUR_PLATE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COLOUR_PLATE_COSTS };
    const parsed = JSON.parse(raw);
    return {
      1: Number(parsed[1] ?? parsed['1']) || DEFAULT_COLOUR_PLATE_COSTS[1],
      2: Number(parsed[2] ?? parsed['2']) || DEFAULT_COLOUR_PLATE_COSTS[2],
      4: Number(parsed[4] ?? parsed['4']) || DEFAULT_COLOUR_PLATE_COSTS[4],
    };
  } catch {
    return { ...DEFAULT_COLOUR_PLATE_COSTS };
  }
}

export function saveColourPlateCosts(costs) {
  const next = {
    1: Number(costs[1] ?? costs['1']) || 0,
    2: Number(costs[2] ?? costs['2']) || 0,
    4: Number(costs[4] ?? costs['4']) || 0,
  };
  localStorage.setItem(COLOUR_PLATE_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function resetColourPlateCosts() {
  localStorage.removeItem(COLOUR_PLATE_STORAGE_KEY);
  return { ...DEFAULT_COLOUR_PLATE_COSTS };
}

const PROFIT_STORAGE_KEY = 'amz_calculator_profit_v1';

/** The rates this browser last used, or the standard price list. */
export function localCalculatorRates() {
  return { rates: loadReamRates(), plateCosts: loadColourPlateCosts(), profitPct: Number(localStorage.getItem(PROFIT_STORAGE_KEY)) || 0 };
}

export function keepCalculatorRates({ rates, plateCosts, profitPct }) {
  saveReamRates(rates);
  saveColourPlateCosts(plateCosts);
  localStorage.setItem(PROFIT_STORAGE_KEY, String(Number(profitPct) || 0));
}

/** The rates saved for everyone, as the server keeps them: { paper: { rowId: rate }, plates, profitPct }. */
export function ratesFromServer(saved) {
  return {
    rates: DEFAULT_REAM_RATES.map((row) => ({ ...row, rate500: Number(saved.paper?.[row.id] ?? row.rate500) || 0 })),
    plateCosts: { ...DEFAULT_COLOUR_PLATE_COSTS, ...saved.plates },
    profitPct: Number(saved.profitPct) || 0,
  };
}

export const ratesForServer = ({ rates, plateCosts, profitPct }) => ({
  paper: Object.fromEntries(rates.map((row) => [row.id, Number(row.rate500) || 0])),
  plates: plateCosts,
  profitPct: Number(profitPct) || 0,
});

/** What the AI Agent is given to price a job with. */
export const ratesForAgent = ({ rates, plateCosts, profitPct }) => ({
  paper: rates.filter((row) => row.rate500 > 0).map((row) => ({
    type: PAPER_CATEGORIES.find((category) => category.id === row.category).label, size: row.sizeId, gsm: row.gsm, quality: row.quality, rate: row.rate500,
  })),
  plates: plateCosts,
  profitPct,
});

export function lookupReamRate(rates, { category, sizeId, gsm, quality }) {
  const list = Array.isArray(rates) ? rates : DEFAULT_REAM_RATES;
  return list.find((r) => (
    r.category === category
    && r.sizeId === sizeId
    && String(r.gsm) === String(gsm)
    && r.quality === quality
  )) || null;
}

export function sizesForCategory(rates, category) {
  const seen = new Set();
  const out = [];
  (rates || DEFAULT_REAM_RATES).forEach((r) => {
    if (r.category !== category || seen.has(r.sizeId)) return;
    seen.add(r.sizeId);
    out.push({ id: r.sizeId, label: r.sizeLabel });
  });
  return out;
}

export function gsmsForSelection(rates, category, sizeId) {
  const seen = new Set();
  const out = [];
  (rates || DEFAULT_REAM_RATES).forEach((r) => {
    if (r.category !== category || r.sizeId !== sizeId || seen.has(String(r.gsm))) return;
    seen.add(String(r.gsm));
    out.push(String(r.gsm));
  });
  return out;
}

export function applyPaperSelection(form, rates, patch = {}) {
  const next = { ...form, ...patch };
  // The quality that was asked for. One without a price falls back below, but only for that paper,
  // so the price of a paper does not depend on what was picked before it.
  next.qualityWanted = patch.paperQuality || form.qualityWanted || form.paperQuality || 'normal';
  next.paperQuality = next.qualityWanted;
  const category = next.paperCategory || 'paper_sheet';
  const sizes = sizesForCategory(rates, category);
  if (!sizes.some((s) => s.id === next.paperSizeId)) {
    next.paperSizeId = sizes[0]?.id || next.paperSizeId;
  }
  const gsms = gsmsForSelection(rates, category, next.paperSizeId);
  if (!gsms.includes(String(next.paperGsm))) {
    next.paperGsm = gsms[0] || next.paperGsm;
  }
  const row = lookupReamRate(rates, {
    category,
    sizeId: next.paperSizeId,
    gsm: next.paperGsm,
    quality: next.paperQuality,
  });
  // If selected quality has no rate, try the other quality
  let rateRow = row;
  if (!rateRow || !(Number(rateRow.rate500) > 0)) {
    const altQ = next.paperQuality === 'normal' ? 'good' : 'normal';
    const alt = lookupReamRate(rates, {
      category,
      sizeId: next.paperSizeId,
      gsm: next.paperGsm,
      quality: altQ,
    });
    if (alt && Number(alt.rate500) > 0) {
      next.paperQuality = altQ;
      rateRow = alt;
    }
  }
  next.reamRate500 = Number(rateRow?.rate500) || 0;
  next.paperCostPerSheet = next.reamRate500 / REAM_SHEETS;

  const preset = PAPER_SHEET_PRESETS.find((p) => p.id === next.paperSizeId);
  if (preset && preset.id !== 'custom') {
    next.sheetPreset = preset.id;
    next.sheetWidth = preset.w;
    next.sheetHeight = preset.h;
    next.sheetUnit = preset.unit;
  }

  const catLabel = PAPER_CATEGORIES.find((c) => c.id === category)?.label || category;
  next.paperType = catLabel;
  return next;
}

export function applyColourPlateCost(form, plateCosts, colourId) {
  const key = String(colourId ?? form.colour ?? '4');
  const costs = plateCosts || DEFAULT_COLOUR_PLATE_COSTS;
  return {
    ...form,
    colour: key,
    colourPlateCost: Number(costs[key] ?? costs[Number(key)]) || 0,
  };
}

/** Press composing charts (inches): Original cut size vs Composing (print) size. */
export const COMPOSING_SIZE_CHARTS = [
  {
    id: '17x27',
    title: 'Paper Size (17 × 27)',
    sheetW: 17,
    sheetH: 27,
    unit: 'inch',
    paperTypeHint: 'Paper',
    rows: [
      { sn: 1, size: '17×27/2', originalW: 13.5, originalH: 17, composingW: 12.5, composingH: 16 },
      { sn: 2, size: '17×27/4', originalW: 8.5, originalH: 13.5, composingW: 7.5, composingH: 12.5 },
      { sn: 3, size: '17×27/8', originalW: 8.5, originalH: 6.75, composingW: 7.5, composingH: 5.75 },
      { sn: 4, size: '17×27/16', originalW: 6.75, originalH: 4.25, composingW: 5.75, composingH: 3.25 },
      { sn: 5, size: '17×27/32', originalW: 4.25, originalH: 3.375, composingW: 3.75, composingH: 2.8 },
    ],
  },
  {
    id: '20x30',
    title: 'Paper Size (20 × 30)',
    sheetW: 20,
    sheetH: 30,
    unit: 'inch',
    paperTypeHint: 'Paper',
    rows: [
      { sn: 1, size: '20×30/2', originalW: 15, originalH: 20, composingW: 14, composingH: 19 },
      { sn: 2, size: '20×30/4', originalW: 10, originalH: 15, composingW: 9, composingH: 14 },
      { sn: 3, size: '20×30/8', originalW: 7.5, originalH: 10, composingW: 6.5, composingH: 9 },
      { sn: 4, size: '20×30/16', originalW: 5, originalH: 7.5, composingW: 4, composingH: 6.5 },
      { sn: 5, size: '20×30/32', originalW: 3.75, originalH: 5, composingW: 3, composingH: 4 },
    ],
  },
  {
    id: '22x28',
    title: 'Ivory Card (22 × 28)',
    sheetW: 22,
    sheetH: 28,
    unit: 'inch',
    paperTypeHint: 'Ivory Card',
    rows: [
      { sn: 1, size: '22×28/2', originalW: 14, originalH: 22, composingW: 13, composingH: 21 },
      { sn: 2, size: '22×28/4', originalW: 11, originalH: 14, composingW: 10, composingH: 13 },
      { sn: 3, size: '22×28/8', originalW: 7, originalH: 11, composingW: 6, composingH: 10 },
      { sn: 4, size: '22×28/16', originalW: 7, originalH: 5.5, composingW: 6, composingH: 4.5 },
      { sn: 5, size: '22×28/32', originalW: 5.5, originalH: 3.5, composingW: 4.5, composingH: 2.5 },
    ],
  },
  {
    id: '17x24',
    title: 'Carbonless (17 × 24)',
    sheetW: 17,
    sheetH: 24,
    unit: 'inch',
    paperTypeHint: 'NCR',
    rows: [
      { sn: 1, size: '17×24/2', originalW: 12, originalH: 17, composingW: 11, composingH: 16 },
      { sn: 2, size: '17×24/4', originalW: 8.5, originalH: 12, composingW: 7.5, composingH: 11 },
      { sn: 3, size: '17×24/8', originalW: 6, originalH: 8.5, composingW: 5, composingH: 7.5 },
      { sn: 4, size: '17×24/16', originalW: 4.25, originalH: 6, composingW: 3.25, composingH: 5 },
      { sn: 5, size: '17×24/32', originalW: 3, originalH: 4.25, composingW: 2.25, composingH: 3.25 },
    ],
  },
  {
    id: '25x30',
    title: 'Boxboard (25 × 30)',
    sheetW: 25,
    sheetH: 30,
    unit: 'inch',
    paperTypeHint: 'Other',
    rows: [
      { sn: 1, size: '25×30/2', originalW: 15, originalH: 25, composingW: 14, composingH: 24 },
      { sn: 2, size: '25×30/4', originalW: 12.5, originalH: 15, composingW: 11.5, composingH: 14 },
      { sn: 3, size: '25×30/8', originalW: 12.5, originalH: 7.5, composingW: 11.5, composingH: 6.5 },
      { sn: 4, size: '25×30/16', originalW: 12.5, originalH: 3.75, composingW: 11.5, composingH: 2.75 },
      { sn: 5, size: '25×30/32', originalW: 12.5, originalH: 1.875, composingW: 11.5, composingH: 1.25 },
    ],
  },
  {
    id: '23x36',
    title: 'Paper Size (23 × 36)',
    sheetW: 23,
    sheetH: 36,
    unit: 'inch',
    paperTypeHint: 'Paper',
    rows: [
      { sn: 1, size: '23×36/2', originalW: 18, originalH: 23, composingW: 17, composingH: 22 },
      { sn: 2, size: '23×36/4', originalW: 11.5, originalH: 18, composingW: 10.5, composingH: 17 },
      { sn: 3, size: '23×36/8', originalW: 9, originalH: 11.5, composingW: 8, composingH: 10.5 },
      { sn: 4, size: '23×36/16', originalW: 5.75, originalH: 9, composingW: 4.75, composingH: 8 },
      { sn: 5, size: '23×36/32', originalW: 4.5, originalH: 5.75, composingW: 3.5, composingH: 4.75 },
    ],
  },
];

/** Paper that each chart is for. */
const CHART_PAPER = { '22x28': 'every_card', '17x24': 'carbonless', '25x30': 'box_board' };

/** Original and composing size are the same cut of the sheet, so both take the same number of sheets. */
export function applyComposingSize(form, chart, row, useComposing = true) {
  const w = useComposing ? row.composingW : row.originalW;
  const h = useComposing ? row.composingH : row.originalH;
  return {
    ...form,
    unit: chart.unit || 'inch',
    sheetPreset: chart.id,
    sheetWidth: chart.sheetW,
    sheetHeight: chart.sheetH,
    sheetUnit: chart.unit || 'inch',
    paperType: chart.paperTypeHint === 'Paper' ? form.paperType || 'Art Paper' : (chart.paperTypeHint || form.paperType),
    finishedWidth: w,
    finishedHeight: h,
    printWidth: row.originalW,
    printHeight: row.originalH,
    margin: 0,
    composingSizeLabel: row.size,
  };
}

/** A chart row put into the costing form, with the sheet and paper of that chart. */
export function applyComposingRow(form, rates, chart, row, useComposing) {
  return applyPaperSelection(applyComposingSize(form, chart, row, useComposing), rates, {
    paperSizeId: chart.id,
    // The paper already chosen stays when it comes in this sheet, such as Art Card on 23 × 36.
    paperCategory: sizesForCategory(rates, form.paperCategory).some((size) => size.id === chart.id)
      ? form.paperCategory
      : CHART_PAPER[chart.id] || 'paper_sheet',
  });
}

/** A typed finished size is also the size cut from the sheet, until a bigger cut is typed after it. */
export function applyFinishedSize(form, patch) {
  const next = { ...form, ...patch };
  return { ...next, printWidth: next.finishedWidth, printHeight: next.finishedHeight, composingSizeLabel: '' };
}

/** The same sizes in the other unit. */
export function applyUnit(form, unit) {
  if (unit === form.unit) return form;
  const turn = (value) => Number(fromMm(toMm(value, form.unit), unit).toFixed(unit === 'inch' ? 4 : 3));
  return {
    ...form,
    unit,
    ...Object.fromEntries(['finishedWidth', 'finishedHeight', 'printWidth', 'printHeight'].map((key) => [key, turn(form[key])])),
  };
}

export const PAPER_TYPES = [
  'Art Card', 'Art Paper', 'Offset Paper', 'Bond Paper', 'Maplitho',
  'Ivory Card', 'Kraft', 'NCR', 'Sticker', 'Vinyl', 'Other',
];

export const PRINT_METHODS = ['Offset', 'Digital', 'Screen', 'UV'];
export const COLOUR_OPTIONS = [
  { id: '1', label: 'Single Colour', plates: 1, defaultPlateCost: 1200 },
  { id: '2', label: 'Two Colour', plates: 2, defaultPlateCost: 2000 },
  { id: '4', label: 'Four Colour (CMYK)', plates: 4, defaultPlateCost: 3000 },
];
export const SIDE_OPTIONS = [
  { id: '1', label: 'Single Side', multiplier: 1 },
  { id: '2', label: 'Double Side', multiplier: 2 },
];

export const FINISHING_PROCESSES = [
  { id: 'lamination', label: 'Lamination' },
  { id: 'spotUv', label: 'Spot UV' },
  { id: 'dieCutting', label: 'Die Cutting' },
  { id: 'numbering', label: 'Numbering' },
  { id: 'perforation', label: 'Perforation' },
  { id: 'folding', label: 'Folding' },
  { id: 'creasing', label: 'Creasing' },
  { id: 'emboss', label: 'Emboss' },
  { id: 'deboss', label: 'Deboss' },
  { id: 'foil', label: 'Foil' },
  { id: 'stitching', label: 'Stitching' },
  { id: 'binding', label: 'Binding' },
];

export const STORAGE_KEY = 'amz_printing_costings_v1';

export function toMm(value, unit) {
  const n = Number(value) || 0;
  return unit === 'inch' ? n * 25.4 : n;
}

export function fromMm(mm, unit) {
  const n = Number(mm) || 0;
  return unit === 'inch' ? n / 25.4 : n;
}

/** Best nest of finished pieces on one sheet (0° or 90°). */
export function optimizeSheetLayout({
  sheetW,
  sheetH,
  pieceW,
  pieceH,
  unit = 'mm',
  margin = 0,
}) {
  const sw = toMm(sheetW, unit) - toMm(margin, unit) * 2;
  const sh = toMm(sheetH, unit) - toMm(margin, unit) * 2;
  const pw = toMm(pieceW, unit);
  const ph = toMm(pieceH, unit);

  if (sw <= 0 || sh <= 0 || pw <= 0 || ph <= 0) {
    return {
      piecesPerSheet: 0,
      cols: 0,
      rows: 0,
      orientation: 'none',
      usedAreaMm2: 0,
      sheetAreaMm2: Math.max(0, toMm(sheetW, unit) * toMm(sheetH, unit)),
      wasteAreaMm2: 0,
      utilizationPct: 0,
    };
  }

  // A hair of tolerance, so that inches turned into millimetres do not lose a piece.
  const fit = (space, piece) => Math.floor(space / piece + 1e-4);
  const layouts = [
    {
      orientation: 'horizontal',
      cols: fit(sw, pw),
      rows: fit(sh, ph),
      pieceW: pw,
      pieceH: ph,
    },
    {
      orientation: 'vertical',
      cols: fit(sw, ph),
      rows: fit(sh, pw),
      pieceW: ph,
      pieceH: pw,
    },
  ].map((L) => ({
    ...L,
    piecesPerSheet: Math.max(0, L.cols) * Math.max(0, L.rows),
  }));

  const best = layouts.reduce((a, b) => (b.piecesPerSheet > a.piecesPerSheet ? b : a));
  const sheetAreaMm2 = toMm(sheetW, unit) * toMm(sheetH, unit);
  const usedAreaMm2 = best.piecesPerSheet * pw * ph;
  const wasteAreaMm2 = Math.max(0, sheetAreaMm2 - usedAreaMm2);
  const utilizationPct = sheetAreaMm2 > 0 ? (usedAreaMm2 / sheetAreaMm2) * 100 : 0;

  return {
    piecesPerSheet: best.piecesPerSheet,
    cols: best.cols,
    rows: best.rows,
    orientation: best.orientation,
    usedAreaMm2,
    sheetAreaMm2,
    wasteAreaMm2,
    utilizationPct,
    altLayouts: layouts,
  };
}

export function emptyFinishingState() {
  return FINISHING_PROCESSES.reduce((acc, p) => {
    acc[p.id] = { enabled: false, mode: 'perPiece', amount: 0 };
    return acc;
  }, {});
}

export function defaultFullForm(rates, plateCosts, profitPct = 0) {
  const base = {
    productName: '',
    jobName: '',
    quantity: 1000,
    finishedWidth: 4,
    finishedHeight: 6.5,
    unit: 'inch',
    paperCategory: 'paper_sheet',
    paperSizeId: '20x30',
    paperGsm: '80',
    paperQuality: 'normal',
    paperType: 'Paper Sheet',
    sheetPreset: '20x30',
    sheetWidth: 20,
    sheetHeight: 30,
    sheetUnit: 'inch',
    reamRate500: 7600,
    paperCostPerSheet: 7600 / REAM_SHEETS,
    printWidth: 4,
    printHeight: 6.5,
    margin: 0,
    wastagePct: 5,
    printMethod: 'Offset',
    colour: '4',
    sides: '1',
    machineCostPerSheet: 0,
    colourPlateCost: 3000,
    platePrice: 0,
    finishing: emptyFinishingState(),
    labourCost: 0,
    packingCost: 0,
    deliveryCost: 0,
    miscCost: 0,
    profitPct,
    composingSizeLabel: '',
  };
  const withPaper = applyPaperSelection(base, rates || DEFAULT_REAM_RATES, {});
  return applyColourPlateCost(withPaper, plateCosts || DEFAULT_COLOUR_PLATE_COSTS, withPaper.colour);
}

export function applySheetPreset(form, presetId) {
  const preset = PAPER_SHEET_PRESETS.find((p) => p.id === presetId) || PAPER_SHEET_PRESETS[1];
  if (preset.id === 'custom') {
    return { ...form, sheetPreset: 'custom' };
  }
  return {
    ...form,
    sheetPreset: preset.id,
    sheetWidth: preset.w,
    sheetHeight: preset.h,
    sheetUnit: preset.unit,
  };
}

const positive = (value) => Math.max(0, Number(value) || 0);

/** Sheets for a job. The number of printed sides never changes it. */
export function sheetsNeeded(quantity, piecesPerSheet, wastagePct) {
  // Without the tolerance 7% of 100 sheets would round up to 8.
  const up = (value) => Math.max(0, Math.ceil(value - 1e-9));
  const requiredSheets = piecesPerSheet > 0 ? up(positive(quantity) / piecesPerSheet) : 0;
  const wastageSheets = up(requiredSheets * positive(wastagePct) / 100);
  return { requiredSheets, wastageSheets, finalSheets: requiredSheets + wastageSheets };
}

export function calculateFullCost(form) {
  const qty = positive(form.quantity);
  const pieceW = Number(form.printWidth || form.finishedWidth) || 0;
  const pieceH = Number(form.printHeight || form.finishedHeight) || 0;

  // Nest using print size on sheet; sheet may be in different unit than finished unit
  const sheetUnit = form.sheetUnit || form.unit || 'mm';
  const pieceUnit = form.unit || 'mm';

  // Convert piece dims into sheet unit for layout
  const pieceWInSheetUnit = fromMm(toMm(pieceW, pieceUnit), sheetUnit);
  const pieceHInSheetUnit = fromMm(toMm(pieceH, pieceUnit), sheetUnit);

  const layout = optimizeSheetLayout({
    sheetW: form.sheetWidth,
    sheetH: form.sheetHeight,
    pieceW: pieceWInSheetUnit,
    pieceH: pieceHInSheetUnit,
    unit: sheetUnit,
    margin: form.margin || 0,
  });

  const piecesPerSheet = layout.piecesPerSheet;
  const { requiredSheets, wastageSheets, finalSheets } = sheetsNeeded(qty, piecesPerSheet, form.wastagePct);

  // Paper: (sheets ÷ 500) × ream price.
  const reamRate = positive(form.reamRate500);
  const paperCost = (finalSheets / REAM_SHEETS) * reamRate;
  const reamsUsed = finalSheets / REAM_SHEETS;

  const colour = COLOUR_OPTIONS.find((c) => c.id === String(form.colour)) || COLOUR_OPTIONS[2];
  const sides = SIDE_OPTIONS.find((s) => s.id === String(form.sides)) || SIDE_OPTIONS[0];
  const platesRequired = colour.plates * sides.multiplier;
  const plateCost = positive(form.colourPlateCost) * sides.multiplier;

  const printPerSheet = positive(form.machineCostPerSheet) * sides.multiplier;
  const printingCost = finalSheets * printPerSheet;

  let finishingCost = 0;
  const finishingBreakdown = [];
  FINISHING_PROCESSES.forEach((proc) => {
    const row = form.finishing?.[proc.id];
    if (!row?.enabled) return;
    const amount = positive(row.amount);
    const cost = row.mode === 'fixed' ? amount : amount * qty;
    finishingCost += cost;
    finishingBreakdown.push({ id: proc.id, label: proc.label, mode: row.mode, amount, cost });
  });

  const labourCost = positive(form.labourCost);
  const packingCost = positive(form.packingCost);
  const deliveryCost = positive(form.deliveryCost);
  const miscCost = positive(form.miscCost);

  const totalProductionCost =
    paperCost + plateCost + printingCost + finishingCost + labourCost + packingCost + deliveryCost + miscCost;
  const costPerPiece = qty > 0 ? totalProductionCost / qty : 0;
  const customerRate = Math.round(totalProductionCost * (1 + positive(form.profitPct) / 100));

  return {
    layout,
    // Why there is no price yet, or ''. A missing rate must not look like a cheap job.
    problem: !piecesPerSheet ? 'This size does not fit on the sheet' : !reamRate ? 'Paper rate not set' : '',
    sides: sides.multiplier,
    piecesPerSheet,
    requiredSheets,
    wastageSheets,
    finalSheets,
    reamRate500: reamRate,
    reamsUsed,
    paperCost,
    platesRequired,
    plateCost,
    printPerSheet,
    printingCost,
    finishingCost,
    finishingBreakdown,
    labourCost,
    packingCost,
    deliveryCost,
    miscCost,
    totalProductionCost,
    costPerPiece,
    customerRate,
    customerPerPiece: qty > 0 ? customerRate / qty : 0,
    utilizationPct: layout.utilizationPct,
    wasteAreaMm2: layout.wasteAreaMm2,
    usedAreaMm2: layout.usedAreaMm2,
    sheetAreaMm2: layout.sheetAreaMm2,
    orientation: layout.orientation,
    cols: layout.cols,
    rows: layout.rows,
  };
}

export function loadSavedCostings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** A saved costing as the form it was saved from, with the rates of that day. */
export function savedCostingForm(entry, blank) {
  const f = entry.form || {};
  if (entry.mode !== 'simple') {
    const reamRate500 = f.reamRate500 ?? (Number(f.paperCostPerSheet) || 0) * REAM_SHEETS;
    return { ...blank, ...f, reamRate500, finishing: { ...blank.finishing, ...f.finishing } };
  }
  const width = f.pieceWidth || f.finishedWidth || f.printWidth;
  const height = f.pieceHeight || f.finishedHeight || f.printHeight;
  const known = Object.fromEntries(Object.entries({
    jobName: f.jobName,
    quantity: f.quantity,
    unit: f.unit,
    finishedWidth: width,
    finishedHeight: height,
    printWidth: width,
    printHeight: height,
    paperSizeId: f.sheetPreset,
    sheetPreset: f.sheetPreset,
    sheetWidth: f.sheetWidth,
    sheetHeight: f.sheetHeight,
    sheetUnit: f.sheetUnit,
    reamRate500: f.reamRate500 || (Number(f.paperCostPerSheet) || 0) * REAM_SHEETS,
    wastagePct: f.wastagePct,
    machineCostPerSheet: f.printCostPerSheet ?? f.machineCostPerSheet,
    sides: f.sides,
    colour: f.colour,
    colourPlateCost: f.colourPlateCost,
    labourCost: f.labourPackMisc ?? f.labourCost,
  }).filter(([, value]) => value != null));
  return { ...blank, ...known };
}

export function persistSavedCostings(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 100)));
}

export function saveCosting(entry) {
  const list = loadSavedCostings();
  const next = [{ ...entry, id: entry.id || `cost_${Date.now()}`, savedAt: new Date().toISOString() }, ...list];
  persistSavedCostings(next);
  return next;
}

export function deleteCosting(id) {
  const next = loadSavedCostings().filter((x) => x.id !== id);
  persistSavedCostings(next);
  return next;
}

export function formatArea(mm2, unit = 'mm') {
  if (unit === 'inch') {
    const in2 = mm2 / (25.4 * 25.4);
    return `${in2.toFixed(2)} in²`;
  }
  return `${(mm2 / 100).toFixed(1)} cm²`;
}
