import { toast } from 'sonner';
import { openWhatsAppChat } from '@/services/notifications';
import { vendorPaymentMessage } from '@/utils/whatsappMessages';

export function openVendorPaymentWhatsApp(payment, company, options = {}) {
  const text = vendorPaymentMessage({
    name: payment.party || payment.customerName,
    amount: payment.amount,
    date: payment.date,
    reference: payment.refId || payment.reference || payment.id,
    companyName: company?.name,
  });
  const result = openWhatsAppChat(payment.partyPhone, text, options);
  if (result?.ok) toast.message('WhatsApp opened. Tap Send to confirm.');
  else toast.error('Could not open WhatsApp');
}

export function showVendorPaymentNotification(payment, notification, company) {
  if (notification?.status === 'accepted') {
    toast.success('Payment confirmation submitted to WhatsApp');
  } else if (notification?.status === 'uncertain' || notification?.status === 'sending') {
    toast.message('Payment saved. WhatsApp has not confirmed the message yet.');
  } else if (notification?.status === 'disabled') {
    toast.message('Payment saved. WhatsApp is disabled in Settings.');
  } else if (notification?.status === 'missing_phone' || !payment.partyPhone) {
    toast.message('Payment saved. Add a WhatsApp number to the vendor account.');
  } else {
    toast.message('Payment saved. WhatsApp needs manual confirmation.', {
      action: { label: 'Open WhatsApp', onClick: () => openVendorPaymentWhatsApp(payment, company) },
      duration: 10000,
    });
  }
}
