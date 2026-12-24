/* Shows a strip inside the ERP when the online ERP or the backup has not been reached for a day. */
(function () {
  var bar = document.createElement('a');
  bar.href = '/local/';
  bar.target = '_blank';
  bar.className = 'erp-local-notice';
  var css = document.createElement('style');
  css.textContent = '.erp-local-notice{position:fixed;left:12px;bottom:12px;z-index:9999;max-width:340px;background:#8a1c1c;color:#fff;font:600 14px sans-serif;padding:10px 14px;border-radius:8px;text-decoration:none}@media print{.erp-local-notice{display:none!important}}';
  document.head.appendChild(css);
  function check() {
    fetch('/local/notice').then(function (r) { return r.json(); }).then(function (s) {
      var text = s.onlineLate ? 'Online ERP aur website se 24 ghante se data nahi mila. Yahan dabayein.'
        : s.backupLate ? 'Backup 24 ghante se nahi hua. Yahan dabayein.' : '';
      bar.textContent = text;
      if (text && !bar.parentNode) document.body.appendChild(bar);
      if (!text && bar.parentNode) bar.remove();
    }).catch(function () {});
  }
  /* The dashboard's installer button is this computer's way to the setup page instead. */
  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('a[href^="/amz-erp-office-installer"]');
    if (!link) return;
    event.preventDefault();
    window.open('/local/', '_blank');
  }, true);
  setTimeout(check, 2000);
  setInterval(check, 60 * 1000);
})();
