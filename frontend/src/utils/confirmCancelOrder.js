let pending = null;
const listeners = new Set();

function change(next) {
  pending = next;
  listeners.forEach((listener) => listener());
}

export const pendingCancel = () => pending?.order || null;

export function subscribeCancel(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Shows the warning (CancelOrderDialog) and resolves to true only when the person says yes. */
export function confirmCancelOrder(order) {
  pending?.resolve(false);
  return new Promise((resolve) => { change({ order, resolve }); });
}

export function answerCancelOrder(yes) {
  const asked = pending;
  if (!asked) return;
  change(null);
  asked.resolve(yes);
}
