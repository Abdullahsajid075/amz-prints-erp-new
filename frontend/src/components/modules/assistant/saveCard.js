import { assistantAPI, ordersAPI, productsAPI, purchasesAPI, vendorsAPI } from '@/services/api';
import { clearGasCache } from '@/services/gasClient';
import { emailNoticeText } from '@/utils/orderEmail';
import { compressGalleryImageFile } from '@/utils/productImage';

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
