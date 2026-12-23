import { slipMoney } from './slipMoney.js';

const same = (a, b) => { if (a !== b) throw new Error(`slipMoney.selftest: ${a} should be ${b}`); };
same(slipMoney(12500), '12,500');
same(slipMoney('99.5'), '99.50');
same(slipMoney(0.1 + 0.2), '0.30');
same(slipMoney(undefined), '0');
console.log('slipMoney ok');
