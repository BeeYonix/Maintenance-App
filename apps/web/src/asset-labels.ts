export type LabelAsset = {
  id: string;
  name: string;
  machineCode: string | null;
  qrCodeValue: string;
  site: { name: string; code: string };
};

function filenamePart(value: string) {
  return value.replace(/[^a-z0-9-]+/gi, '-').replace(/^-|-$/g, '').slice(0, 48) || 'machine';
}

export async function copyQrIdentifier(value: string) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return; } catch { /* Local HTTP may block the clipboard API. */ }
  }
  const input = document.createElement('textarea');
  input.value = value;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  const copied = document.execCommand('copy');
  input.remove();
  if (!copied) throw new Error('Clipboard access is unavailable. Download the QR label instead.');
}

export async function downloadMachineLabels(assets: LabelAsset[]) {
  if (!assets.length) throw new Error('There are no machines to download.');
  const [{ default: QRCode }, { jsPDF }] = await Promise.all([import('qrcode'), import('jspdf')]);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const columns = 2;
  const rows = 4;
  const width = 92;
  const height = 66;
  const gapX = 6;
  const gapY = 5;
  const left = (210 - columns * width - gapX) / 2;
  const top = (297 - rows * height - (rows - 1) * gapY) / 2;

  for (let index = 0; index < assets.length; index++) {
    if (index && index % (columns * rows) === 0) pdf.addPage();
    const asset = assets[index]!;
    const column = index % columns;
    const row = Math.floor((index % (columns * rows)) / columns);
    const x = left + column * (width + gapX);
    const y = top + row * (height + gapY);
    const png = await QRCode.toDataURL(asset.qrCodeValue, { errorCorrectionLevel: 'H', margin: 2, width: 512 });
    pdf.setDrawColor(175, 185, 200);
    pdf.rect(x, y, width, height);
    pdf.addImage(png, 'PNG', x + (width - 40) / 2, y + 2, 40, 40);
    pdf.setTextColor(18, 24, 39);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    const nameLines = pdf.splitTextToSize(asset.name, width - 8) as string[];
    pdf.text(nameLines.slice(0, 2), x + width / 2, y + 46, { align: 'center' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    const detail = [asset.machineCode, asset.site.name].filter(Boolean).join('  |  ');
    pdf.text(pdf.splitTextToSize(detail, width - 8).slice(0, 2), x + width / 2, y + 56, { align: 'center' });
  }
  const suffix = assets.length === 1 ? filenamePart(assets[0]!.name) : 'all-machines';
  pdf.save(`maintenance-qr-${suffix}.pdf`);
}
