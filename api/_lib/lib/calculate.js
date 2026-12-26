/** Works out a sum such as "ceil(1000/8) * 1.05 * 12". Throws when it is not a sum. */
const FUNCTIONS = { ceil: Math.ceil, floor: Math.floor, round: Math.round, max: Math.max, min: Math.min };

function calculate(expression) {
  const source = String(expression ?? '').replace(/×/g, '*').replace(/÷/g, '/').slice(0, 500);
  const tokens = source.match(/\d+(?:\.\d+)?|\.\d+|[a-z]+|\S/gi) || [];
  let at = 0;
  const take = (token) => (tokens[at] === token ? (at += 1, true) : false);
  const need = (token) => { if (!take(token)) throw new Error(`"${token}" is missing`); };

  function value() {
    if (take('-')) return -value();
    if (take('(')) {
      const inside = sum();
      need(')');
      return inside;
    }
    const token = tokens[at] ?? '';
    at += 1;
    if (/^[\d.]/.test(token) && Number.isFinite(Number(token))) return Number(token);
    if (!Object.hasOwn(FUNCTIONS, token)) throw new Error(`"${token}" is not a number`);
    need('(');
    const list = [sum()];
    while (take(',')) list.push(sum());
    need(')');
    return FUNCTIONS[token](...list.map((n) => Number(n.toPrecision(12))));
  }
  function product() {
    let result = value();
    for (;;) {
      if (take('*')) result *= value();
      else if (take('/')) result /= value();
      else return result;
    }
  }
  function sum() {
    let result = product();
    for (;;) {
      if (take('+')) result += product();
      else if (take('-')) result -= product();
      else return result;
    }
  }

  const result = sum();
  if (at < tokens.length) throw new Error(`"${tokens[at]}" was not expected`);
  if (!Number.isFinite(result)) throw new Error('it has no result');
  return Number(result.toFixed(4));
}

module.exports = { calculate };
