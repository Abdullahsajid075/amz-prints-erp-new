/**
 * Variations on amzprints.com. This function is sent to the browser as text inside the
 * catalog script (websiteCatalogSync.js), so it uses only what is passed to it.
 *
 * On a product page it shows each variation the way it was set up in the ERP and keeps the
 * price, the photo and the id that goes to the cart in step with what is chosen. The id is
 * "product~choice~choice"; the server prices it again when the order is placed.
 */
function showProductOptions(byId, tools) {
  var hasChoice = function (product) {
    return (product.optionGroups || []).some(function (group) { return !group.required || group.choices.length > 1; });
  };
  var money = tools.money;

  // On a list the customer cannot choose, so the button opens the product.
  document.querySelectorAll('.shop-card [data-add-cart]').forEach(function (box) {
    var id = box.getAttribute('data-add-cart');
    var product = byId[id.toLowerCase()];
    var button = box.querySelector('[data-add-to-cart]');
    if (!product || !button || !hasChoice(product)) return;
    var link = document.createElement('a');
    link.className = button.className;
    link.href = '/product/?id=' + encodeURIComponent(product.id);
    link.textContent = 'Select options';
    button.replaceWith(link);
  });

  var box = document.querySelector('.product-detail [data-add-cart]');
  if (!box) return;
  var parts = box.getAttribute('data-add-cart').split('~');
  var product = byId[parts[0].toLowerCase()];
  var groups = (product && product.optionGroups) || [];
  if (!groups.length) return;

  var known = function (id) { return groups.some(function (group) { return group.choices.some(function (choice) { return choice.id === id; }); }); };
  var chosen = parts.slice(1).filter(known);
  if (!chosen.length) chosen = tools.defaultChoices(groups);
  var sale = Number(product.salePrice) || 0;
  var regular = Number(product.basePrice) || 0;
  var info = box.closest('.product-detail');
  var priceLine = info.querySelector('.product-detail__price');
  var total = info.querySelector('[data-azx-price]');
  var photo = info.querySelector('[data-main-image]');
  var button = box.querySelector('[data-add-to-cart]');

  var style = document.createElement('style');
  style.textContent = '.amz-opt{border:0;margin:0 0 1rem;padding:0;min-width:0}.amz-opt legend{font-weight:700;margin-bottom:.45rem;padding:0}.amz-opt legend small{font-weight:400;opacity:.7}'
    + '.amz-opt__items{display:flex;flex-wrap:wrap;gap:.5rem}.amz-opt__items--rows{display:grid}'
    + '.amz-opt select{width:100%;min-height:46px;padding:.5rem .75rem;border:1px solid #cfc8c0;border-radius:10px;background:#fff;color:#24211e;font:inherit}'
    + '.amz-opt label{display:flex;align-items:center;gap:.6rem;min-height:46px;padding:.5rem .9rem;border:1px solid #cfc8c0;border-radius:10px;background:#fff;color:#24211e;cursor:pointer}'
    + '.amz-opt label:hover{border-color:#c84208}.amz-opt label.is-on{border-color:#c84208;background:#fff1e8;box-shadow:inset 0 0 0 1px #c84208}'
    + '.amz-opt label:focus-within{outline:2px solid #c84208;outline-offset:2px}.amz-opt label span{flex:1}.amz-opt label em{font-style:normal;font-size:.88em;opacity:.75;white-space:nowrap}'
    + '.amz-opt input{accent-color:#c84208;width:1.1rem;height:1.1rem;margin:0;flex:none}.amz-opt__items:not(.amz-opt__items--rows) input{position:absolute;opacity:0;width:1px;height:1px}';
  document.head.appendChild(style);

  var note = function (group, choice) {
    var amount = Number(choice.price) || 0;
    if (!amount) return '';
    return (group.full ? '' : '+ ') + money(amount);
  };

  var refresh = function () {
    var price = tools.priceChoices(sale > 0 ? sale : regular, groups, chosen);
    var before = tools.priceChoices(regular, groups, chosen);
    var missing = groups.filter(function (group) {
      return group.required && !group.choices.some(function (choice) { return chosen.indexOf(choice.id) >= 0; });
    })[0];
    if (priceLine) {
      priceLine.textContent = '';
      if (before > price) {
        var old = document.createElement('del');
        old.className = 'product-price__old';
        old.textContent = money(before);
        priceLine.append(old, ' ');
      }
      priceLine.append(money(price) + (product.unit ? ' ' + product.unit : ''));
    }
    // The page's own script reads this amount when the quantity changes.
    if (total) {
      total.setAttribute('data-azx-price', price);
      var quantity = box.querySelector('[data-pd-qty-input]');
      if (quantity) quantity.dispatchEvent(new Event('input', { bubbles: true }));
    }
    // Always in the order of the form, so the same choices are one line in the cart.
    var inOrder = [];
    groups.forEach(function (group) { group.choices.forEach(function (choice) { if (chosen.indexOf(choice.id) >= 0) inOrder.push(choice.id); }); });
    box.setAttribute('data-add-cart', [product.id].concat(inOrder).join('~'));
    if (button) {
      button.disabled = !!missing;
      button.textContent = missing ? 'Select ' + missing.name : 'Add to cart';
    }
    form.querySelectorAll('label').forEach(function (label) { label.classList.toggle('is-on', label.querySelector('input').checked); });
  };

  var form = document.createElement('div');
  form.setAttribute('data-amz-options', '');
  groups.forEach(function (group) {
    var field = document.createElement('fieldset');
    field.className = 'amz-opt';
    var legend = document.createElement('legend');
    legend.textContent = group.name + ' ';
    if (!group.required) {
      var small = document.createElement('small');
      small.textContent = '(optional)';
      legend.append(small);
    }
    field.append(legend);
    var set = function (ids) {
      chosen = chosen.filter(function (id) { return !group.choices.some(function (choice) { return choice.id === id; }); }).concat(ids);
      var picked = group.choices.filter(function (choice) { return ids.indexOf(choice.id) >= 0 && choice.image; })[0];
      if (picked && photo) photo.src = picked.image;
      refresh();
    };

    if (group.type === 'select') {
      var select = document.createElement('select');
      select.setAttribute('aria-label', group.name);
      if (!group.required) select.append(new Option('None', ''));
      group.choices.forEach(function (choice) {
        var text = note(group, choice);
        select.append(new Option(choice.name + (text ? ' (' + text + ')' : ''), choice.id, false, chosen.indexOf(choice.id) >= 0));
      });
      select.addEventListener('change', function () { set(select.value ? [select.value] : []); });
      field.append(select);
    } else {
      var items = document.createElement('div');
      var many = group.type === 'check';
      items.className = 'amz-opt__items' + (group.type === 'buttons' || group.type === 'color' ? '' : ' amz-opt__items--rows');
      group.choices.forEach(function (choice) {
        var label = document.createElement('label');
        var input = document.createElement('input');
        var name = document.createElement('span');
        input.type = many ? 'checkbox' : 'radio';
        input.name = 'amz-option-' + group.id;
        input.value = choice.id;
        input.checked = chosen.indexOf(choice.id) >= 0;
        name.textContent = choice.name;
        label.append(input);
        if (group.type === 'color' && choice.color) {
          var dot = document.createElement('i');
          dot.style.cssText = 'width:1.4rem;height:1.4rem;border-radius:50%;border:1px solid rgba(0,0,0,.25);flex:none';
          dot.style.backgroundColor = choice.color;
          label.append(dot);
        }
        label.append(name);
        var text = note(group, choice);
        if (text) {
          var extra = document.createElement('em');
          extra.textContent = text;
          label.append(extra);
        }
        var read = function () {
          set(Array.prototype.filter.call(items.querySelectorAll('input'), function (one) { return one.checked; }).map(function (one) { return one.value; }));
        };
        input.addEventListener('change', read);
        // An optional single choice can be taken back with a second click.
        if (!many && !group.required) {
          input.addEventListener('click', function () {
            if (input.getAttribute('data-was') === '1') { input.checked = false; read(); }
            items.querySelectorAll('input').forEach(function (one) { one.setAttribute('data-was', one.checked ? '1' : ''); });
          });
        }
        items.append(label);
      });
      field.append(items);
    }
    form.append(field);
  });

  // The page's own "Option" list never reached the cart, so this takes its place.
  var older = document.getElementById('amz-product-variation');
  if (older) {
    var olderLabel = document.querySelector('label[for="amz-product-variation"]');
    if (olderLabel) olderLabel.remove();
    older.replaceWith(form);
  } else {
    (total || box).before(form);
  }
  refresh();
}

module.exports = { showProductOptions };
