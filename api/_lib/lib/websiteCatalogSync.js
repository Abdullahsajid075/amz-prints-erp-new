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
function websiteCatalogSyncScript(apiBase) {
  const base = String(apiBase || 'https://api.amzprints.com').trim().replace(/\/+$/, '');
  return `(function () {
  'use strict';
  // No cache-busting query param on purpose: the server sends a short shared
  // Cache-Control (see /public/products in dispatch.js), so repeat page loads
  // across every visitor can be served from the Hostinger CDN edge instead of
  // each one re-downloading the full (often multi-MB, image-heavy) catalog.
  var API = ${JSON.stringify(base)} + '?path=' + encodeURIComponent('/public/products');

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

  function showSalePrice(element, product) {
    if (!element || !product) return;
    var regular = Number(product.basePrice || product.rate);
    var sale = Number(product.salePrice);
    if (!Number.isFinite(regular) || !Number.isFinite(sale) || sale <= 0 || sale >= regular) return;

    var money = function (amount) {
      return 'Rs. ' + amount.toLocaleString('en-PK', {
        minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
        maximumFractionDigits: 2,
      });
    };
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
