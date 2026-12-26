/**
 * Browser script for amzprints.com (theme 3.12.0 shop-cards).
 * Always reads the live ERP catalog and hides anything without a real photo.
 * Same rule for old rows and newly saved products.
 *
 * `apiBase` must be the base URL this script itself was served from (e.g.
 * https://api.amzprints.com). Never hardcode a domain here — a previous
 * hardcoded `amz-prints-api.vercel.app` silently broke the whole website
 * catalog sync once that Vercel deployment was paused, because the browser
 * kept trying to fetch products from a dead host even after the API moved.
 * Deriving it from the actual request host makes this self-healing if the
 * API domain ever changes again.
 */
const { defaultChoices, priceChoices } = require('./productOptions');
const { showProductOptions } = require('./websiteProductOptions');

function websiteCatalogSyncScript(apiBase) {
  const base = String(apiBase || 'https://api.amzprints.com').trim().replace(/\/+$/, '');
  return `(function () {
  'use strict';
  // No cache-busting query param on purpose: the server sends a short shared
  // Cache-Control (see /public/products in dispatch.js), so repeat page loads
  // across every visitor can be served from the Hostinger CDN edge instead of
  // each one re-downloading the full (often multi-MB, image-heavy) catalog.
  var API = ${JSON.stringify(base)} + '?path=' + encodeURIComponent('/public/products');

  var process = document.querySelector('.home-process');
  if (process) {
    var processStyle = document.createElement('style');
    processStyle.textContent = [
      '.home-process.amz-process-timeline{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;margin-block:1.5rem}',
      '.home-process.amz-process-timeline>li{position:relative;display:grid;grid-template-rows:2.75rem 5rem 7rem 2.75rem 5rem;justify-items:center;align-items:start;gap:0;padding:0 .8rem;border:0;background:none;box-shadow:none;text-align:center}',
      '.amz-process-timeline>li>.home-process__icon{grid-row:3;align-self:center;position:relative;z-index:1;width:5.75rem;height:5.75rem;border-radius:50%;margin:0}',
      '.amz-process-timeline>li>.home-process__icon b{display:none}',
      '.amz-process-timeline>li>strong{grid-row:1;align-self:end;border-inline-start:3px solid #ff6900;padding:.35rem .65rem;background:#ff690014;border-radius:0 .4rem .4rem 0}',
      '.amz-process-timeline>li>span:not(.home-process__icon){grid-row:2;max-width:17rem;margin:.45rem auto 0}',
      '.amz-process-timeline>li:nth-child(even)>strong{grid-row:4;border-inline-start-color:#27272a;background:#27272a0d}',
      '.amz-process-timeline>li:nth-child(even)>span:not(.home-process__icon){grid-row:5}',
      '.amz-process-timeline>li:not(:last-child)::after{content:"";position:absolute;left:50%;top:11.25rem;width:100%;height:3.5rem;border:2px dashed #ff6900;border-top:0;border-radius:0 0 50% 50%;opacity:.7;pointer-events:none}',
      '.amz-process-timeline>li:nth-child(even):not(:last-child)::after{transform:translateY(-100%) rotate(180deg);border-color:#27272a}',
      '@media(max-width:800px){.home-process.amz-process-timeline{grid-template-columns:1fr;gap:1.25rem}.home-process.amz-process-timeline>li{grid-template-columns:4.5rem minmax(0,1fr);grid-template-rows:auto auto;gap:.25rem 1rem;justify-items:start;text-align:left;padding:0}.amz-process-timeline>li>.home-process__icon{grid-column:1;grid-row:1/3;width:4rem;height:4rem}.amz-process-timeline>li:nth-child(n)>strong{grid-column:2;grid-row:1}.amz-process-timeline>li:nth-child(n)>span:not(.home-process__icon){grid-column:2;grid-row:2;max-width:none;margin:0}.amz-process-timeline>li:nth-child(n):not(:last-child)::after{left:1.95rem;top:4rem;width:0;height:1.25rem;border:0;border-left:2px dashed #ff6900;border-radius:0;transform:none}}',
    ].join('');
    document.head.appendChild(processStyle);
    process.classList.add('amz-process-timeline');
  }

  var trackingInstruction = 'Use the Tracking ID from your order slip or confirmation message.';
  var trackingForm = document.querySelector('form.track-card');
  if (trackingForm) {
    var trackingInput = trackingForm.querySelector('input[name="code"]');
    var trackingLabel = trackingForm.querySelector('label span');
    if (trackingInput) trackingInput.placeholder = 'e.g. 27KRM';
    if (trackingLabel) trackingLabel.textContent = 'Tracking ID';
    var trackingHelp = document.getElementById('track-number-help');
    if (trackingHelp) trackingHelp.textContent = trackingInstruction;
  }
  document.querySelectorAll('.amz-banner p, .track-home p, details a').forEach(function (element) {
    if (/^Enter your order (?:number|ID)(?: |[.])/i.test(element.textContent.trim())) {
      element.textContent = trackingInstruction;
    }
  });

  function realPhoto(src) {
    var s = String(src || '').trim();
    return s.length >= 12 && (/^data:image\\//i.test(s) || /^https?:\\/\\//i.test(s));
  }

  function ready(p) {
    if (!p || p.active === false) return false;
    var images = Array.isArray(p.images) ? p.images.slice() : [];
    if (p.image) images.unshift(p.image);
    if (p.photo) images.unshift(p.photo);
    var desc = String(p.description || p.fullDescription || '')
      .replace(/<[^>]*>/g, ' ').replace(/\\s+/g, ' ').trim();
    return images.some(realPhoto) && desc.length >= 3;
  }

  function listed(p) {
    return ready(p) && p.showOnWebsite !== false;
  }

  function money(amount) {
    return 'Rs. ' + amount.toLocaleString('en-PK', {
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
      maximumFractionDigits: 2,
    });
  }

  ${defaultChoices.toString()}
  ${priceChoices.toString()}
  ${showProductOptions.toString()}

  function showSalePrice(element, product) {
    if (!element || !product) return;
    var regular = Number(product.regularPrice || product.basePrice || product.rate);
    var sale = Number(product.effectivePrice || product.salePrice);
    if (!Number.isFinite(regular) || !Number.isFinite(sale) || sale <= 0 || sale >= regular) return;

    var originalPrice = document.createElement('del');
    originalPrice.className = 'product-price__old';
    originalPrice.style.textDecoration = 'line-through';
    originalPrice.textContent = money(regular);
    var salePrice = document.createElement('strong');
    salePrice.className = 'product-price__sale';
    salePrice.textContent = money(sale) + (product.unit ? ' / ' + product.unit : '');
    element.replaceChildren(originalPrice, document.createTextNode(' '), salePrice);
  }

  function apply(products) {
    products = (products || []).filter(listed);
    var allow = Object.create(null);
    products.forEach(function (p) {
      allow[String(p.id || '').toLowerCase()] = p;
      allow[String(p.name || '').trim().toLowerCase()] = p;
    });
    var el = document.getElementById('amz-products-data');
    if (el) el.textContent = JSON.stringify(products);
    if (window.amzCommerce) window.amzCommerce.products = products;

    document.querySelectorAll('[data-product-id], .shop-card').forEach(function (card) {
      var id = String(card.getAttribute('data-product-id') || card.getAttribute('data-id') || '').toLowerCase();
      var titleNode = card.querySelector('.shop-card__title, h3, h2');
      var title = titleNode ? String(titleNode.textContent || '').trim().toLowerCase() : '';
      if (!id && !title) return;
      var product = (id && allow[id]) || (title && allow[title]);
      if (product) {
        card.hidden = false;
        card.style.removeProperty('display');
        card.removeAttribute('data-amz-delisted');
        showSalePrice(card.querySelector('.shop-card__price, .product-card__price'), product);
        return;
      }
      card.hidden = true;
      card.style.display = 'none';
      card.setAttribute('data-amz-delisted', '1');
    });

    showProductOptions(allow, { money: money, defaultChoices: defaultChoices, priceChoices: priceChoices });

    var modalTitle = document.querySelector('[data-pm-title]');
    var modalPrice = document.querySelector('[data-pm-price]');
    if (modalTitle && modalPrice) {
      var updateModalPrice = function () {
        showSalePrice(modalPrice, allow[String(modalTitle.textContent || '').trim().toLowerCase()]);
      };
      new MutationObserver(updateModalPrice).observe(modalTitle, { childList: true, characterData: true, subtree: true });
      updateModalPrice();
    }
  }

  fetch(API, { credentials: 'omit' })
    .then(function (r) { return r.json(); })
    .then(function (data) { apply(data && data.products ? data.products : []); })
    .catch(function () { /* keep server markup if API is unreachable */ });
})();`;
}

module.exports = { websiteCatalogSyncScript };
