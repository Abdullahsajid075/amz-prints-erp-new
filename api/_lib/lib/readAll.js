const { supabase } = require('../db');

const PAGE = 1000;

/** Supabase returns at most 1000 rows per request, so read a whole table in pages. */
async function readAll(table, columns = '*', shape) {
  const rows = new Map();
  for (let from = 0; ; from += PAGE) {
    let query = supabase.from(table).select(columns);
    if (shape) query = shape(query);
    const { data, error } = await query.order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    // A row saved between two pages shifts the next page, so keep each id once.
    (data || []).forEach((row, index) => rows.set(row.id ?? `row-${from + index}`, row));
    if (!data || data.length < PAGE) return [...rows.values()];
  }
}

const newestFirst = (query) => query.order('created_at', { ascending: false });

module.exports = { readAll, newestFirst };
