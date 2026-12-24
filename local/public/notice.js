/* Shows a strip inside the ERP when the cloud backup has not worked for a day. */
(function () {
  var bar;
  function check() {
    fetch('/local/notice').then(function (r) { return r.json(); }).then(function (s) {
      if (!s.backupLate) { if (bar) { bar.remove(); bar = null; } return; }
      if (bar) return;
      bar = document.createElement('a');
      bar.href = '/local/';
      bar.target = '_blank';
      bar.className = 'no-print';
      bar.textContent = 'Backup 24 ghante se nahi hua. Yahan dabayein.';
      bar.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;background:#8a1c1c;color:#fff;font:600 14px sans-serif;padding:10px 14px;border-radius:8px;text-decoration:none';
      document.body.appendChild(bar);
      var css = document.createElement('style');
      css.textContent = '@media print{.no-print{display:none!important}}';
      document.head.appendChild(css);
    }).catch(function () {});
  }
  /* The dashboard's installer button is this computer's way to the setup page instead. */
  document.addEventListener('click', function (event) {
    var link = event.target.closest && event.target.closest('a[href^="/amz-erp-office-installer"]');
    if (!link) return;
    event.preventDefault();
    window.open('/local/', '_blank');
  }, true);
  setTimeout(check, 4000);
  setInterval(check, 10 * 60 * 1000);
})();
