/* Tells people inside the ERP which copy they are in, and when a backup is late. */
(function () {
  var bar = document.createElement('a');
  bar.href = '/local/';
  bar.target = '_blank';
  bar.className = 'erp-local-notice';
  var css = document.createElement('style');
  css.textContent = '.erp-local-notice{position:fixed;left:12px;bottom:12px;z-index:9999;max-width:340px;color:#fff;font:600 14px sans-serif;padding:10px 14px;border-radius:8px;text-decoration:none}@media print{.erp-local-notice{display:none!important}}';
  document.head.appendChild(css);
  function check() {
    fetch('/local/notice').then(function (r) { return r.json(); }).then(function (s) {
      var text = s.copyLate ? 'Online ERP ki copy 24 ghante se nahi aayi. Yahan dabayein.'
        : s.backupLate ? 'Backup 24 ghante se nahi hua. Yahan dabayein.'
          : s.mode === 'copy' ? 'Online ERP ki copy: yahan sirf dekhein. Online band ho to yahan dabayein.'
            : s.mode === 'standin' ? 'Online ERP ki jagah yeh computer chal raha hai.' : '';
      bar.textContent = text;
      bar.style.background = s.copyLate || s.backupLate ? '#8a1c1c' : '#3b2a20';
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
