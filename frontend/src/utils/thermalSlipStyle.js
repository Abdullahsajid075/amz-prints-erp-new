/** 80mm thermal roll. Black only: a thermal head prints colour and grey as faint dots. */
export const THERMAL_SLIP_STYLE = `
  @page { size:80mm auto; margin:2.5mm 4mm; }
  * { box-sizing:border-box; }
  body { width:72mm; margin:0 auto; font:600 12px/1.35 Arial,Helvetica,sans-serif; color:#000; background:#fff;
    print-color-adjust:exact; -webkit-print-color-adjust:exact; }
  .hero { text-align:center; padding:0 0 6px; }
  .hero img { display:block; max-width:40mm; height:13mm; margin:0 auto 4px; object-fit:contain; filter:grayscale(1) contrast(1.4); }
  .hero h1 { margin:0; font-size:18px; line-height:1.15; font-weight:900; letter-spacing:-.01em; }
  .hero p { margin:2px 0 0; font-size:11px; overflow-wrap:anywhere; }
  .banner { padding:5px 4px; color:#fff; background:#000; text-align:center; font-size:13px; font-weight:900; letter-spacing:.14em; }
  .copy { margin-top:3px; text-align:center; font-size:11px; font-weight:900; letter-spacing:.1em; }
  .track { margin-top:6px; padding:4px; border:2px solid #000; text-align:center; break-inside:avoid; }
  .track span { display:block; font-size:10px; font-weight:800; letter-spacing:.08em; text-transform:uppercase; }
  .track strong { font:900 21px/1.15 Arial,Helvetica,sans-serif; letter-spacing:.08em; overflow-wrap:anywhere; }
  .rows { padding:6px 0; }
  .row { display:flex; justify-content:space-between; gap:8px; padding:1.5px 0; font-variant-numeric:tabular-nums; }
  .row strong { min-width:0; text-align:right; font-weight:800; overflow-wrap:anywhere; }
  .items { border-top:2px solid #000; border-bottom:2px solid #000; }
  .item { padding:5px 0; break-inside:avoid; }
  .item + .item { border-top:1px dashed #000; }
  .item b { display:block; font-size:13px; font-weight:800; overflow-wrap:anywhere; }
  .item small { display:block; font-size:11px; font-weight:600; }
  .item .row { padding:1px 0 0; }
  .item .row strong { font-size:13px; }
  .grand { display:flex; justify-content:space-between; align-items:baseline; gap:8px; padding:5px 0; font-weight:900;
    border-top:1px solid #000; border-bottom:1px solid #000; break-inside:avoid; }
  .grand span { font-size:15px; letter-spacing:.06em; }
  .grand strong { font-size:23px; line-height:1.1; font-variant-numeric:tabular-nums; }
  .due { display:flex; justify-content:space-between; gap:8px; margin-top:4px; padding:5px 6px; color:#fff; background:#000;
    font-size:14px; font-weight:900; break-inside:avoid; }
  .sign { margin-top:12mm; padding-top:3px; border-top:1px solid #000; text-align:center; font-size:11px; }
  .pay-qr-row, .qr-row, .barcode-wrap { break-inside:avoid; }
  .pay-qr-row img { filter:grayscale(1) contrast(1.6); }
  .qr-row { margin:8px 0 6px; }
  .qr-row .qr-box img { width:24mm; height:24mm; }
  .barcode-wrap { margin-top:4px; }
  .thanks { margin-top:7px; text-align:center; font-size:13px; font-weight:900; }
  .services { margin-top:5px; padding-top:5px; border-top:1px dashed #000; text-align:center; font-size:10.5px; line-height:1.4; }
  .powered { margin-top:5px; text-align:center; font-size:10px; }
`;
