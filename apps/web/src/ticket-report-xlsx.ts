import { strToU8, zipSync } from 'fflate';

export type ExportTicket = {
  ticketNo: string; description: string; status: string; createdAt: string;
  technicianDescription: string; etaRevisionReasons: { reason: string; createdAt: string }[];
  downtimeMinutes: number | null; machineTotalDowntimeMinutes: number | null; machineAverageDowntimeMinutes: number | null;
  asset: { name: string }; site: { name: string };
  raisedBy: { user: { name: string | null; email: string } };
  assignedTo: { user: { name: string | null; email: string } } | null;
};

const headings = ['Ticket', 'Machine', 'Factory', 'Raised by', 'Technician', 'Status', 'Raised at', 'Machine total downtime (min)', 'Machine average downtime (min)', 'Supervisor description', 'Technician description', 'ETA extension reasons'];
const widths = [17, 32, 24, 23, 23, 20, 24, 28, 30, 60, 60, 60];
const escapeXml = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const cell = (value: string | number | null, col: number, row: number, style: number) => value === null ? '' : typeof value === 'number'
  ? `<c r="${String.fromCharCode(65 + col)}${row}" s="${style}"><v>${value}</v></c>`
  : `<c r="${String.fromCharCode(65 + col)}${row}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;

function ticketValues(ticket: ExportTicket): (string | number | null)[] {
  return [ticket.ticketNo, ticket.asset.name, ticket.site.name, ticket.raisedBy.user.name || ticket.raisedBy.user.email,
    ticket.assignedTo?.user.name || ticket.assignedTo?.user.email || 'Not assigned', ticket.status.replaceAll('_', ' '),
    new Date(ticket.createdAt).toLocaleString(), ticket.machineTotalDowntimeMinutes,
    ticket.machineAverageDowntimeMinutes, ticket.description, ticket.technicianDescription, ticket.etaRevisionReasons.map((event) => `${new Date(event.createdAt).toLocaleString()}: ${event.reason}`).join('\n')];
}

function reportDateLabel(fromDate?: string, toDate?: string) {
  return fromDate && toDate ? `${fromDate} to ${toDate}` : fromDate ? `From ${fromDate}` : toDate ? `Through ${toDate}` : 'All dates';
}

export function buildTicketReportXlsx(tickets: ExportTicket[], totalDowntimeMinutes = tickets.reduce((sum, ticket) => sum + (ticket.downtimeMinutes ?? 0), 0), fromDate?: string, toDate?: string) {
  const rows = [`<row r="1" ht="36" customHeight="1">${headings.map((heading, col) => cell(heading, col, 1, 1)).join('')}</row>`,
    ...tickets.map((ticket, index) => {
      const row = index + 2;
      const style = index % 2 === 0 ? 0 : 2;
      return `<row r="${row}" ht="30" customHeight="1">${ticketValues(ticket).map((value, col) => cell(value, col, row, col === 1 || col >= 9 ? (style === 0 ? 3 : 4) : style)).join('')}</row>`;
    })];
  const totalRow = tickets.length + 2;
  rows.push(`<row r="${totalRow}" ht="34" customHeight="1">${cell('TOTAL DOWNTIME - ALL MACHINES', 0, totalRow, 1)}${cell(totalDowntimeMinutes, 7, totalRow, 1)}</row>`);
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:L${totalRow}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData><autoFilter ref="A1:L${tickets.length + 1}"/></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><color rgb="FF172538"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17324D"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs></styleSheet>`;
  const files = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(reportDateLabel(fromDate, toDate))}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': sheet,
    'xl/styles.xml': styles,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, content]) => [name, strToU8(content)])));
}

export async function exportTicketReportXlsx(tickets: ExportTicket[], totalDowntimeMinutes: number, fromDate?: string, toDate?: string) {
  const bytes = buildTicketReportXlsx(tickets, totalDowntimeMinutes, fromDate, toDate);
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `maintenance-ticket-report_${reportDateLabel(fromDate, toDate).replaceAll(' ', '_')}.xlsx`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
