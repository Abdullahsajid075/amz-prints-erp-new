/** CODE128 barcode as inline SVG, so a slip prints without waiting for the internet. */

const PATTERNS = (
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 '
  + '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 '
  + '232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 '
  + '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 '
  + '111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
  + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 '
  + '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'
).split(' ');
const START_B = 104;
const START_C = 105;
const STOP = 106;

/** Bar and space widths, starting with a bar. Characters outside CODE128-B become "-". */
export function code128Widths(text) {
  const chars = String(text || '');
  // Set C puts two digits in one symbol, so a number takes half the room.
  const digits = /^(\d\d){2,}$/.test(chars);
  const start = digits ? START_C : START_B;
  const values = digits ? chars.match(/../g).map(Number) : [...chars].map((char) => {
    const value = char.charCodeAt(0) - 32;
    return value >= 0 && value <= 94 ? value : 13;
  });
  const check = values.reduce((sum, value, i) => sum + value * (i + 1), start) % 103;
  return [start, ...values, check, STOP].map((value) => PATTERNS[value]).join('');
}

export function code128Svg(text, { height = 36, id = 'barcode' } = {}) {
  const widths = code128Widths(text);
  let x = 0;
  let bars = '';
  [...widths].forEach((width, i) => {
    if (i % 2 === 0) bars += `<rect x="${x}" width="${width}" height="${height}"/>`;
    x += Number(width);
  });
  // Whole printer dots (203 dpi) keep the bars sharp enough to scan.
  const dot = 25.4 / 203;
  const dots = x * dot * 3 <= 66 ? 3 : 2;
  const label = String(text || '').replace(/[&<>"]/g, '');
  return `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label}" viewBox="0 0 ${x} ${height}"`
    + ` preserveAspectRatio="none" shape-rendering="crispEdges" fill="#000"`
    + ` style="display:block;margin:0 auto;width:${(x * dot * dots).toFixed(2)}mm;height:${height}px">${bars}</svg>`
    + `<div class="barcode-text" style="text-align:center;font:700 10px/1.4 monospace;letter-spacing:.08em">${label}</div>`;
}
