/**
 * Draws a document the AI Agent made (api/_lib/lib/assistantRecords.js) as a real PDF file.
 * The PDF library is loaded only when a document is on the screen.
 *
 * The library's own fonts hold Western letters only. Any other text, such as Urdu, is drawn
 * by the browser, which joins and orders the letters rightly, and goes in as a picture.
 */
import { buildDocumentFilename } from './documentFilename';

const INK = [36, 33, 30];
const GREY = [110, 104, 98];
const ORANGE = [200, 66, 8];
const MARGIN = 14;

const plain = (text) => /^[\x20-\x7E\n\u00A0-\u00FF]*$/.test(text);
/** Marks that have a Western twin, so they do not turn a whole cell into a picture. */
const tidy = (value) => String(value ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/₨/g, 'Rs').replace(/\r/g, '').replace(/\t/g, ' ');
const amount = (value) => Number(value || 0).toLocaleString('en', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
function show(value, type) {
  if (type === 'money') return Number(value) ? amount(value) : '-';
  if (type === 'balance') return Number(value) < 0 ? `${amount(-value)} advance` : amount(value);
  return type === 'number' ? amount(value) : tidy(value);
}

/** The text as a picture, wrapped to `width` millimetres. size is in points. */
function textPicture(text, { width, size, bold = false, colour = INK }) {
  const scale = 12;
  const font = (size * 25.4) / 72;
  const lineHeight = font * 1.6;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  const setFont = () => { pen.font = `${bold ? '700 ' : ''}${font * scale}px "Noto Nastaliq Urdu", "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif`; };
  setFont();
  const lines = text.split('\n').flatMap((paragraph) => {
    const rows = [''];
    paragraph.split(' ').forEach((word) => {
      const longer = rows.at(-1) ? `${rows.at(-1)} ${word}` : word;
      if (rows.at(-1) && pen.measureText(longer).width > width * scale) rows.push(word);
      else rows[rows.length - 1] = longer;
    });
    return rows;
  });
  const rtl = /[\u0590-\u08FF]/.test(text);
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(lines.length * lineHeight * scale);
  setFont();
  pen.fillStyle = `rgb(${colour.join()})`;
  pen.textBaseline = 'middle';
  pen.direction = rtl ? 'rtl' : 'ltr';
  pen.textAlign = rtl ? 'right' : 'left';
  lines.forEach((line, index) => pen.fillText(line, rtl ? canvas.width : 0, (index + 0.5) * lineHeight * scale, canvas.width));
  return { canvas, width, height: lines.length * lineHeight };
}

async function logoPicture(src) {
  if (!src) return null;
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 600 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toDataURL();
    return canvas;
  } catch {
    // A logo that cannot be read leaves the company name alone at the top.
    return null;
  }
}

export async function documentPdf(doc, company = {}) {
  const [{ jsPDF }, { autoTable }, logo] = await Promise.all([import('jspdf'), import('jspdf-autotable'), logoPicture(company.logo)]);
  const wide = doc.sections.some((section) => section.columns.length > 7);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: wide ? 'landscape' : 'portrait', compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const inner = pageWidth - MARGIN * 2;
  let y = MARGIN;

  const room = (height) => { if (y + height > pageHeight - 18) { pdf.addPage(); y = MARGIN; } };
  /** Writes text at y and moves on. A long text goes over the page's end line by line. */
  const write = (value, { size = 10, bold = false, colour = INK, width = inner, x = MARGIN, gap = 1 } = {}) => {
    const text = tidy(value);
    if (!text) return;
    if (!plain(text)) {
      const picture = textPicture(text, { width, size, bold, colour });
      room(picture.height);
      pdf.addImage(picture.canvas, 'PNG', x, y, picture.width, picture.height);
      y += picture.height + gap;
      return;
    }
    pdf.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...colour);
    const step = size * 0.47;
    pdf.splitTextToSize(text, width).forEach((line) => { room(step); pdf.text(line, x, y + step * 0.75); y += step; });
    y += gap;
  };

  let left = MARGIN;
  if (logo) {
    const height = Math.min(18, (40 * logo.height) / logo.width);
    const width = (height * logo.width) / logo.height;
    pdf.addImage(logo, 'PNG', MARGIN, y, width, height);
    left += width + 4;
  }
  const top = y;
  write(company.name || 'AMZ Prints', { size: 14, bold: true, x: left, width: inner - (left - MARGIN) });
  write([company.address, company.phone, company.email].filter(Boolean).join('  |  '), { size: 8, colour: GREY, x: left, width: inner - (left - MARGIN) });
  y = Math.max(y, top + (logo ? 19 : 0)) + 1;
  pdf.setDrawColor(...ORANGE).setLineWidth(0.7).line(MARGIN, y, pageWidth - MARGIN, y);
  y += 6;
  write(doc.title, { size: 16, bold: true, colour: ORANGE });
  write(doc.subtitle, { size: 10, colour: GREY, gap: 3 });
  (doc.party || []).filter((row) => row.value).forEach(({ label, value }) => {
    pdf.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...GREY).text(label, MARGIN, y + 3.2);
    write(value, { size: 9.5, x: MARGIN + 28, width: inner - 28 });
  });
  y += 2;

  doc.sections.forEach((section) => {
    const { columns } = section;
    const right = (at) => ['money', 'number', 'balance'].includes(columns[at].type);
    autoTable(pdf, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, bottom: 18 },
      head: [columns.map((column) => column.label)],
      body: section.rows.map((row) => row.map((cell, at) => show(cell, columns[at].type))),
      theme: 'striped',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: wide ? 8 : 9, cellPadding: 1.8, textColor: INK, overflow: 'linebreak' },
      headStyles: { fillColor: INK, textColor: 255 },
      alternateRowStyles: { fillColor: [248, 245, 241] },
      columnStyles: Object.fromEntries(columns.map((_, at) => [at, right(at) ? { halign: 'right', minCellWidth: 18 } : {}])),
      didParseCell: ({ cell, column, section: part }) => {
        if (part === 'head' && right(column.index)) cell.styles.halign = 'right';
        const text = cell.raw == null ? '' : String(cell.raw);
        if (part !== 'body' || plain(text)) return;
        const picture = textPicture(text, { width: Math.min(60, 6 + text.length * 1.7), size: cell.styles.fontSize });
        cell.picture = picture;
        cell.text = [''];
        cell.styles.minCellWidth = Math.min(picture.width, 45) + 3.6;
        cell.styles.minCellHeight = picture.height + 1;
      },
      didDrawCell: ({ cell }) => {
        if (!cell.picture) return;
        const shrink = Math.min(1, (cell.width - 3.6) / cell.picture.width);
        pdf.addImage(cell.picture.canvas, 'PNG', cell.x + 1.8, cell.y + 0.5, cell.picture.width * shrink, cell.picture.height * shrink);
      },
    });
    y = pdf.lastAutoTable.finalY + 7;
  });

  if (doc.body) doc.body.split(/\n\s*\n/).forEach((paragraph) => write(paragraph, { size: 11, gap: 4 }));
  // The report's figures stand in its first table already.
  if (doc.totals.length && doc.sections.length === 1) {
    room(doc.totals.length * 6);
    doc.totals.forEach(({ label, value, type }, index) => {
      const last = index === doc.totals.length - 1;
      pdf.setFont('helvetica', last ? 'bold' : 'normal').setFontSize(last ? 11 : 10).setTextColor(...INK);
      pdf.text(label, pageWidth - MARGIN - 75, y);
      pdf.text(type === 'money' ? `Rs ${amount(value)}` : amount(value), pageWidth - MARGIN, y, { align: 'right' });
      y += 6;
    });
    y += 2;
  }
  write(doc.note, { size: 8.5, colour: GREY });

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page).setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GREY);
    pdf.text(`Page ${page} of ${pages}`, pageWidth - MARGIN, pageHeight - 8, { align: 'right' });
  }
  const name = buildDocumentFilename(doc.title, [doc.party?.find((row) => row.label === 'Customer')?.value, doc.subtitle], { extension: 'pdf' });
  return new File([pdf.output('blob')], name, { type: 'application/pdf' });
}
