const { supabase } = require('../db');
const { cloudConfigured, digitsPhone, sendWhatsAppCloud } = require('./whatsappCloud');
const { truthy } = require('./util');

const money = new Intl.NumberFormat('en-PK', {
  style: 'currency', currency: 'PKR', currencyDisplay: 'code', minimumFractionDigits: 2,
});

function templateValue(value) {
  return String(value || '—').replace(/\s+/g, ' ').trim().slice(0, 150) || '—';
}

async function notifyVendorPayment(payment, loadSettings) {
  const prior = payment.vendor_whatsapp;
  if (prior?.status) return prior;
  const phone = digitsPhone(payment.party_phone);
  if (!/^[1-9]\d{7,14}$/.test(phone)) return { status: 'missing_phone' };

  const name = process.env.WHATSAPP_VENDOR_PAYMENT_TEMPLATE?.trim();
  if (!name || !cloudConfigured()) return { status: 'manual' };

  let claimed = false;
  try {
    const settings = await loadSettings();
    if (!truthy(settings?.notifications?.whatsappEnabled, true)) return { status: 'disabled' };

    const claim = { status: 'sending' };
    const { data, error } = await supabase.from('payments').update({ vendor_whatsapp: claim })
      .eq('id', payment.id).is('vendor_whatsapp', null).select('id').maybeSingle();
    if (error) return { status: 'manual' };
    if (!data) {
      const { data: current } = await supabase.from('payments').select('vendor_whatsapp').eq('id', payment.id).maybeSingle();
      return current?.vendor_whatsapp || { status: 'uncertain' };
    }
    claimed = true;

    const values = [payment.customer_name, money.format(payment.amount), payment.date,
      payment.ref_id || payment.id, money.format(payment.balance_due)];
    const result = await sendWhatsAppCloud({
      phone,
      template: {
        name,
        language: { code: process.env.WHATSAPP_VENDOR_PAYMENT_LANGUAGE?.trim() || 'en' },
        components: [{ type: 'body', parameters: values.map((value) => ({ type: 'text', text: templateValue(value) })) }],
      },
    });
    const status = result.ok && result.messageId
      ? { status: 'accepted', messageId: result.messageId }
      : { status: result.ok || result.uncertain ? 'uncertain' : 'manual' };
    await supabase.from('payments').update({ vendor_whatsapp: status }).eq('id', payment.id);
    return status;
  } catch {
    return { status: claimed ? 'uncertain' : 'manual' };
  }
}

module.exports = { notifyVendorPayment };
