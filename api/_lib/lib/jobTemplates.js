/**
 * Saved print jobs: work that comes often, kept with its products and services so staff
 * only choose the name and type a quantity. Amounts belong to the saved `quantity`; the
 * screen (frontend/src/utils/jobTemplates.js) works them out for a new one.
 */
const { num } = require('./util');
const { asArray } = require('./helpers');
const { offsetSpecs } = require('./offsetCost');

const TEMPLATES_KEY = 'job_templates';
const MAX = 300;

const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const positive = (value) => Math.max(0, num(value));
const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const sameName = (a, b) => text(a).toLowerCase() === text(b).toLowerCase();

const templatesOf = (settings) => asArray(settings && settings[TEMPLATES_KEY]);

const cleanOptions = (row) => asArray(row.options).filter((o) => o && text(o.id)).slice(0, 50)
  .map((o) => ({ id: text(o.id), group: text(o.group), name: text(o.name) }));

function cleanTemplate(body = {}) {
  const name = text(body.name, 120);
  if (!name) fail('Write a name for the saved job.');
  if (!(num(body.quantity) > 0)) fail('Enter the quantity this job is for.');
  const materials = asArray(body.materials).filter((m) => m && text(m.productId)).slice(0, 50).map((m) => ({
    productId: text(m.productId),
    variationId: text(m.variationId),
    options: cleanOptions(m),
    name: text(m.name),
    unit: m.unit === 'own' ? 'own' : '',
    unitLabel: text(m.unitLabel, 40),
    stocked: m.stocked !== false,
    sheetsPerPack: positive(m.sheetsPerPack) || 1,
    rate: positive(m.rate),
    cost: positive(m.cost),
    quantity: positive(m.quantity),
    fixed: m.fixed === true,
  }));
  const services = asArray(body.services).filter((s) => s && text(s.name)).slice(0, 50).map((s) => ({
    productId: text(s.productId),
    options: cleanOptions(s),
    name: text(s.name),
    rate: positive(s.rate),
    outside: s.outside === true && !!text(s.vendorId),
    vendorId: text(s.vendorId),
    vendorName: text(s.vendorName),
    vendorRate: positive(s.vendorRate),
    quantity: positive(s.quantity),
    fixed: s.fixed === true,
    ...offsetSpecs(s),
  }));
  if (!materials.length && !services.length) fail('Add a product or service to the job first.');
  return { name, note: text(body.note, 300), size: text(body.size, 60), quantity: num(body.quantity), materials, services };
}

/** The list with this job added. The same name replaces the old one, only when staff said so. */
function addTemplate(list, body, { id, by }) {
  const clean = cleanTemplate(body);
  const old = list.find((t) => sameName(t.name, clean.name));
  if (old && body.replace !== true) fail(`A saved job named ${old.name} already exists. Use another name or replace it.`, 409);
  if (!old && list.length >= MAX) fail('The list of saved jobs is full. Delete one first.');
  const saved = { ...clean, id: old ? old.id : id, by: text(by), at: new Date().toISOString() };
  return { saved, list: [...list.filter((t) => t !== old), saved].sort((a, b) => a.name.localeCompare(b.name)) };
}

module.exports = { TEMPLATES_KEY, addTemplate, templatesOf };
