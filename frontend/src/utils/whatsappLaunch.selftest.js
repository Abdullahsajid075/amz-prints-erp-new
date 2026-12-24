import { isPhoneOrTablet, readWhatsAppChoice, saveWhatsAppChoice } from './whatsappLaunch.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
assert(!isPhoneOrTablet({ userAgent: WIN }), 'windows is a computer');
assert(!isPhoneOrTablet({ userAgent: WIN, maxTouchPoints: 10 }), 'touch laptop is a computer');
assert(!isPhoneOrTablet({ userAgent: MAC }), 'mac is a computer');
assert(isPhoneOrTablet({ userAgent: MAC, maxTouchPoints: 5 }), 'ipad');
assert(isPhoneOrTablet({ userAgent: ANDROID, maxTouchPoints: 5 }), 'android');

const data = {};
const storage = {
  getItem: (k) => data[k] ?? null,
  setItem: (k, v) => { data[k] = v; },
  removeItem: (k) => { delete data[k]; },
};
const day = 86400000;
assert(readWhatsAppChoice(storage) === '', 'not answered');
saveWhatsAppChoice(storage, 'browser', 0);
assert(readWhatsAppChoice(storage, 6 * day) === 'browser', 'browser is kept');
assert(readWhatsAppChoice(storage, 8 * day) === '', 'browser answer expires');
saveWhatsAppChoice(storage, 'app', 0);
assert(readWhatsAppChoice(storage, 400 * day) === 'app', 'app is kept');
saveWhatsAppChoice(storage, '');
assert(readWhatsAppChoice(storage) === '', 'cleared');
assert(readWhatsAppChoice(null) === '', 'no storage');

console.log('whatsappLaunch ok');
