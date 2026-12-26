import { toast } from 'sonner';
import { openWhatsAppChat } from '@/services/notifications';
import { purchaseNotes, purchaseOrderUrl } from '@/utils/purchaseOrder';
import { purchaseOrderMessage } from '@/utils/whatsappMessages';

/** Opens WhatsApp with the order's details and the link to its page. `reminder` asks about the delivery instead. */
export function sendPurchaseOrder(purchase, phone, company, { reminder = false } = {}) {
  if (!phone) {
    toast.error('Vendor WhatsApp phone missing — add phone in Vendors');
    return;
  }
  const message = purchaseOrderMessage({
    ...purchase,
    poNumber: purchase.poNumber || purchase.purchaseNo || purchase.id,
    date: purchase.purchaseDate || purchase.date,
    totalAmount: purchase.totalAmount || purchase.total,
    notes: purchaseNotes(purchase.notes),
  }, { reminder, companyName: company?.name, link: purchaseOrderUrl(purchase.shareToken) });
  if (!openWhatsAppChat(phone, message).ok) toast.error('Could not open WhatsApp');
  else toast.message(reminder ? 'Delivery reminder opened — tap Send' : 'PO message opened — tap Send');
}
