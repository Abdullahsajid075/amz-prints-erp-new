export const THERMAL_SLIP_STYLE = `
  @page { size:80mm auto; margin:2.5mm; }
  * { box-sizing:border-box; }
  body { --slip-accent:#d82d10; --slip-ink:#111; width:72mm; margin:0 auto;
    font:12px/1.24 Arial,Helvetica,sans-serif; color:var(--slip-ink); background:#fff;
    print-color-adjust:exact; -webkit-print-color-adjust:exact; }
  .hero { text-align:center; border-top:2px solid var(--slip-accent); padding:7px 0 8px; }
  .hero h1 { margin:4px 0 0; font-size:15px; line-height:1.2; font-weight:900; text-transform:uppercase; }
  .hero p { margin:2px 0 0; font-size:10px; overflow-wrap:anywhere; }
  .brand-mark { display:block; width:30px; height:30px; margin:0 auto; object-fit:contain; border-radius:50%; }
  .banner { margin:0 0 7px; padding:7px 3px; color:#fff; background:#111; border-bottom:2px solid var(--slip-accent);
    text-align:center; font-size:10px; font-weight:900; letter-spacing:.15em; }
  .track, .qr-row { position:relative; border:1px solid #111; background:#fafafa; }
  .track::before, .track::after, .qr-row::before, .qr-row::after { content:''; position:absolute; top:0;
    width:6px; height:6px; background:var(--slip-accent); }
  .track::before, .qr-row::before { left:0; }
  .track::after, .qr-row::after { right:0; }
  .track { text-align:center; padding:6px 4px; margin:0 0 8px; break-inside:avoid; }
  .track .lbl { color:var(--slip-accent); font-size:9px; font-weight:900; letter-spacing:.14em; text-transform:uppercase; }
  .track .val { font:800 18px/1.2 monospace; letter-spacing:.06em; margin-top:2px; overflow-wrap:anywhere; }
  .meta-group { padding:3px 0; border-top:1px dashed #a4a4a4; }
  .meta, .total { display:flex; justify-content:space-between; gap:8px; font-size:11px; margin:3px 0; }
  .meta strong { text-align:right; overflow-wrap:anywhere; min-width:0; }
  .delivery-date strong, .extra, .thanks { color:var(--slip-accent); }
  table { width:100%; border-collapse:collapse; margin:5px 0 7px; }
  th { text-align:left; font-size:9px; text-transform:uppercase; border-block:1px solid #111; }
  th, td { padding:4px 0; }
  td { font-size:10px; vertical-align:top; border-bottom:1px dashed #aaa; }
  td:first-child { font-weight:800; overflow-wrap:anywhere; max-width:35mm; }
  .r { text-align:right; white-space:nowrap; padding-left:4px; font-variant-numeric:tabular-nums; }
  .extra { font-size:9px; margin-top:2px; font-weight:600; }
  .totals, .sale-total { border-top:1px solid #111; padding-top:4px; break-inside:avoid; }
  .sale-total { font-size:13px; font-weight:900; }
  .received { color:#06624c; }
  .balance { background:#111; color:#fff; padding:5px 6px; font-size:11px; font-weight:900; text-transform:uppercase; }
  .balance strong { color:#ff7c62; }
  .pay-qr-row, .qr-row, .barcode-wrap { break-inside:avoid; }
  .qr-row { padding:7px 3px; gap:0; }
  .qr-row .qr-box + .qr-box { border-left:1px dashed #aaa; }
  .qr-row .qr-box img { width:22mm; height:22mm; }
  .qr-row .qr-box:nth-child(2) span { color:var(--slip-accent); }
  .barcode-wrap { text-align:center; margin-top:7px; }
  .barcode-wrap svg { max-width:100%; height:auto; }
  .foot, .thanks, .powered { text-align:center; font-weight:800; margin-top:5px; }
  .thanks { font-size:11px; }
  .foot, .powered { font-size:9px; }
  .svc-grid { display:flex; flex-wrap:wrap; gap:4px; margin-top:5px; }
  .svc-card { border:1px solid #aaa; border-radius:3px; padding:3px 4px; font-size:9px; width:calc(50% - 2px); }
`;
