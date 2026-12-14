const MAX_QUANTITY = 1000000;

function invalid(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function quantity(value) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_QUANTITY) {
    throw invalid('Enter a valid whole-number quantity.');
  }
  return parsed;
}

function namedEntry(entry, seen) {
  const id = String(entry?.id || '');
  const label = String(entry?.label || '').trim();
  if (!/^[a-z0-9_-]{1,60}$/i.test(id) || !label || label.length > 100 || seen.has(id)) {
    throw invalid('Each offset option needs a unique ID and a name.');
  }
  seen.add(id);
  return { id, label };
}

function cleanOffsetPricing(raw) {
  if (!raw || raw.enabled !== true) return null;
  const minQuantity = quantity(raw.minQuantity);
  const maxQuantity = quantity(raw.maxQuantity);
  if (maxQuantity < minQuantity) throw invalid('Maximum quantity must be at least the minimum.');
  if (!Array.isArray(raw.groups) || raw.groups.length > 20) throw invalid('Enter up to 20 option groups.');
  const groupIds = new Set();
  const groups = raw.groups.map((group) => {
    const base = namedEntry(group, groupIds);
    const visible = group.visible !== false;
    if (!Array.isArray(group.choices) || group.choices.length > 30 || (visible && !group.choices.length)) {
      throw invalid(base.label + ' needs at least one choice when visible (maximum 30).');
    }
    const choiceIds = new Set();
    const choices = group.choices.map((choice) => {
      const named = namedEntry(choice, choiceIds);
      const amount = Number(choice.amount);
      const cents = Math.round(amount * 100);
      if (choice.amount == null || String(choice.amount).trim() === ''
        || !Number.isSafeInteger(cents) || cents < 0 || cents > 100000000
        || Math.abs(cents / 100 - amount) > 0.000001) {
        throw invalid('Enter a valid price for ' + named.label + ', or 0 for a free choice.');
      }
      if (!['per_piece', 'fixed'].includes(choice.basis)) throw invalid('Select a pricing basis for ' + named.label + '.');
      return { ...named, amount: cents / 100, basis: choice.basis };
    });
    return { ...base, visible, choices };
  });
  if (!groups.some((group) => group.visible)) throw invalid('Enable at least one offset option group.');
  return { enabled: true, minQuantity, maxQuantity, groups };
}

function publicOffsetPricing(pricing) {
  if (!pricing?.enabled) return null;
  return { ...pricing, groups: pricing.groups.filter((group) => group.visible) };
}

function quoteOffset(pricing, requestedQuantity, selections) {
  const qty = quantity(requestedQuantity);
  if (qty < pricing.minQuantity || qty > pricing.maxQuantity) {
    throw invalid('Quantity must be between ' + pricing.minQuantity + ' and ' + pricing.maxQuantity + '.');
  }
  if (!selections || typeof selections !== 'object' || Array.isArray(selections)) {
    throw invalid('Complete the offset printing options.');
  }
  const groups = pricing.groups.filter((group) => group.visible);
  if (Object.keys(selections).length !== groups.length) throw invalid('Complete all visible offset printing options.');
  let cents = 0;
  const options = groups.map((group) => {
    const choice = group.choices.find((item) => item.id === selections[group.id]);
    if (!choice) throw invalid('Select a valid option for ' + group.label + '.');
    const amount = Math.round(choice.amount * 100) * (choice.basis === 'per_piece' ? qty : 1);
    cents += amount;
    return { groupId: group.id, choiceId: choice.id, group: group.label, choice: choice.label, amount: amount / 100 };
  });
  if (cents <= 0) throw invalid('This configuration is not available to purchase online.');
  return { quantity: qty, total: cents / 100, rate: cents / (100 * qty), options };
}

module.exports = { cleanOffsetPricing, publicOffsetPricing, quoteOffset };
