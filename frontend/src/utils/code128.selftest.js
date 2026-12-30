import { code128Widths, code128Svg } from './code128.js';

function assert(cond, msg) {
  if (!cond) throw new Error(`code128.selftest: ${msg}`);
}

// "PJJ123C" is the worked CODE128 example; its check value in set B is 55.
const widths = code128Widths('PJJ123C');
const symbols = widths.slice(0, -7).match(/.{6}/g);
assert(symbols.length === 9, 'start, seven characters and check digit');
assert(symbols[0] === '211214', 'starts in set B');
assert(symbols[1] === '313121', 'P');
assert(widths.endsWith('2331112'), 'stop pattern');
assert(symbols.every((s) => [...s].reduce((sum, n) => sum + Number(n), 0) === 11), 'every symbol is 11 modules');
assert(code128Widths('A\u0627') === code128Widths('A-'), 'unsupported characters become a dash');
// Set C start, 12 and 34 as one symbol each; check = (105 + 12 + 68) % 103 = 82.
assert(code128Widths('1234') === '211232112232131123121241' + '2331112', 'digits use set C');
assert(code128Svg('POS-0001').startsWith('<svg'), 'svg output');
assert(!code128Svg('<b>').includes('<b>'), 'label is safe in HTML');

console.log('code128 ok');
