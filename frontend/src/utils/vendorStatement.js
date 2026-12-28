/** The part of a vendor's statement between two dates, with the balance before it. Lines come oldest first. */
export function statementBetween(statement = [], from = '', to = '') {
  const before = from ? statement.filter((line) => line.date < from) : [];
  const lines = statement.filter((line) => (!from || line.date >= from) && (!to || line.date <= to));
  const sum = (key) => Number(lines.reduce((total, line) => total + line[key], 0).toFixed(2));
  const opening = before.at(-1)?.balance || 0;
  return { opening, lines, billed: sum('billed'), paid: sum('paid'), closing: lines.length ? lines.at(-1).balance : opening };
}
