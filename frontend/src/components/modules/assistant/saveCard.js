import { assistantAPI, invoicesAPI, ordersAPI, productsAPI, purchasesAPI, vendorsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { emailNoticeText } from '@/utils/orderEmail';
import { compressGalleryImageFile } from '@/utils/productImage';

const facts = (lines) => JSON.stringify((lines || []).map((line) => [line.name || '', Number(line.quantity) || 0, Number(line.rate) || 0, line.size || '']));

/** Reads the entry afresh, not from the short cache of the lists. */
async function fresh(api, id) {
  clearGasCache();
  return (await api.getById(id)).data;
}

const invoiceResult = (invoice, note, done) => ({
  note, done, invoice, link: `/invoices/${encodeURIComponent(invoice.id)}`, linkText: 'Open invoice',
});

/**
 * Saves a card the person approved, through the same requests as the ERP's own forms.
 * Every new row carries an id made with the card, so pressing Save again after a lost
 * connection finds the saved row instead of adding a second one.
 */
const SAVERS = {
  async order({ save }) {
    const { data } = await ordersAPI.create(save);
    return {
      note: `Order ${data.orderId} for ${data.customerName} was saved.`,
      done: `Saved as ${data.orderId}`,
      link: `/orders/${encodeURIComponent(data.id)}`,
      linkText: 'Open order',
      order: data,
      warning: data.jobNotice,
    };
  },

  async order_status({ save }) {
    if (save.needsInvoice) await ordersAPI.createInvoice(save.orderId);
    const { data } = await ordersAPI.updateStatus(save.orderId, save.status);
    return {
      note: `Order ${data.orderId} was moved to ${save.status}.`,
      done: `${data.orderId} is now ${save.status}`,
      link: `/orders/${encodeURIComponent(save.orderId)}`,
      linkText: 'Open order',
      order: { ...data, status: save.status },
      event: save.confirmsWebsiteOrder ? 'website_confirmed' : 'status',
      warning: [data.jobNotice, data.invoiceSync?.message, emailNoticeText(data)].filter(Boolean).join('. '),
    };
  },

  async order_edit({ save }) {
    if (save.was) {
      const now = facts((await fresh(ordersAPI, save.orderId)).products);
      // Pressing Save again after a lost connection finds the new lines already there.
      if (now !== JSON.stringify(save.was) && now !== JSON.stringify(save.now)) throw new Error('This order was changed in the meantime. Ask the AI Agent to prepare the change again.');
    }
    const { data } = await ordersAPI.update(save.orderId, save.change);
    return {
      note: `Order ${data.orderId} was changed. Its total is Rs ${data.totalAmount}.`,
      done: `${data.orderId} changed`,
      link: `/orders/${encodeURIComponent(save.orderId)}`,
      linkText: 'Open order',
      warning: [data.jobNotice, emailNoticeText(data)].filter(Boolean).join('. '),
    };
  },

  async invoice({ save }) {
    if (save.body) {
      const { data } = await invoicesAPI.create(save.body);
      return invoiceResult(data, `Invoice ${data.invoiceNumber} for ${data.customerName} was made.`, `Saved as ${data.invoiceNumber}`);
    }
    // An order that is on an invoice already stays there, so this can be repeated.
    let made;
    for (const orderId of save.orderIds) made = (await ordersAPI.createInvoice(orderId)).data;
    let invoice = await fresh(invoicesAPI, made.invoiceId);
    if (save.change) {
      if (facts(invoice.items) !== JSON.stringify(save.was)) throw new Error(`Invoice ${invoice.invoiceNumber} was made, but it holds other items than this card, so the rest was not set. Open the invoice to check it.`);
      invoice = (await invoicesAPI.update(invoice.id, save.change)).data;
    }
    return invoiceResult(invoice, `Invoice ${invoice.invoiceNumber} for ${invoice.customerName} was made.`, `Saved as ${invoice.invoiceNumber}`);
  },

  async invoice_edit({ save }) {
    if (save.was) {
      const now = await fresh(invoicesAPI, save.invoiceId);
      const same = ({ lines, taxRate, discount }) => facts(now.items) === JSON.stringify(lines) && now.taxRate === taxRate && now.discount === discount;
      if (!same(save.was) && !same(save.now)) throw new Error('This invoice was changed in the meantime. Ask the AI Agent to prepare the change again.');
    }
    const { data } = await invoicesAPI.update(save.invoiceId, save.change);
    return invoiceResult(data, `Invoice ${data.invoiceNumber} was changed. Its total is Rs ${data.totalAmount}.`, `${data.invoiceNumber} changed`);
  },

  async lessons({ save }) {
    await assistantAPI.changeLessons(save);
    return { note: 'The lessons on the card were saved.', done: save.save.length ? 'I will remember this' : 'Forgotten' };
  },

  async stock_in({ save, newVendor }) {
    if (newVendor) await vendorsAPI.create(newVendor);
    const { data } = await purchasesAPI.create(save);
    return {
      note: `Goods received were saved as purchase ${data.poNumber} and added to stock.`,
      done: `Saved as ${data.poNumber}, stock updated`,
      link: '/purchases',
      linkText: 'Open purchases',
    };
  },

  async stock_count({ save }) {
    for (const { productId, stock } of save.items) {
      clearGasCache();
      const { data: product } = await productsAPI.getById(productId);
      const { data: updated } = await productsAPI.update(productId, { ...product, stock, replaceMedia: false });
      if (Number(updated.stock) !== stock) throw new Error('Inventory Mode is off, so the stock was not changed. Turn it on in Inventory settings.');
    }
    return { note: 'The corrected stock counts were saved.', done: 'Stock corrected', link: '/warehouse/inventory', linkText: 'Open inventory' };
  },

  async products({ save }, files) {
    for (const { body, photo } of save.items) {
      const file = photo ? files[photo - 1] : null;
      await productsAPI.create({ ...body, images: file ? [await compressGalleryImageFile(file)] : [] });
    }
    return {
      note: `New catalogue items were saved: ${save.items.map(({ body }) => body.name).join(', ')}.`.slice(0, 200),
      done: 'Added to products',
      link: '/warehouse/products',
      linkText: 'Open products',
    };
  },
};

export const saveCard = (card, files = []) => SAVERS[card.kind](card, files);
