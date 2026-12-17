type Cell = string | number | boolean | Date | null;
type Sheet = { sheet: string; data: Cell[][] };

export type UnitMachineRow = {
  sheet: string;
  row: number;
  unit: number;
  name: string;
  machineCode: string;
  capacitySize: string | null;
  installationYear: number | null;
  make: string | null;
  operationDetails: string | null;
};
export type UnitMachineError = { sheet: string; row: number; message: string };

const value = (cell: Cell | undefined) => cell == null ? '' : String(cell).trim();
const normalize = (cell: Cell | undefined) => value(cell).toLowerCase().replace(/[^a-z0-9]/g, '');

export function isUnitMachineWorkbook(sheets: Sheet[]) {
  return sheets.some(({ data }) => data.some((row) => normalize(row[0]) === 'srno' && normalize(row[1]).startsWith('nameofmachine') && normalize(row[3]) === 'codeno'));
}

export function parseUnitMachineWorkbook(sheets: Sheet[]): { rows: UnitMachineRow[]; errors: UnitMachineError[] } {
  const rows: UnitMachineRow[] = [];
  const errors: UnitMachineError[] = [];
  const seenCodes = new Set<string>();
  for (const sheet of sheets) {
    const unitMatch = /^(?:u|unit)[\s_-]*(\d+)$/i.exec(sheet.sheet.trim());
    if (!unitMatch) { errors.push({ sheet: sheet.sheet, row: 1, message: 'Sheet name must be u-1, u-2, and so on' }); continue; }
    const unit = Number(unitMatch[1]);
    const headerIndex = sheet.data.findIndex((row) => normalize(row[0]) === 'srno' && normalize(row[1]).startsWith('nameofmachine') && normalize(row[3]) === 'codeno');
    if (headerIndex < 0) { errors.push({ sheet: sheet.sheet, row: 1, message: 'Machine list header not found; expected Sr. No, Name Of Machine and utilities, and Code No' }); continue; }
    for (let index = headerIndex + 1; index < sheet.data.length; index++) {
      const cells = sheet.data[index]!;
      const serial = value(cells[0]);
      if (!/^\d+$/.test(serial)) continue; // Ignore the second header row, blank formatting, and approval footer.
      const row = index + 1;
      const name = value(cells[1]);
      const machineCode = value(cells[3]);
      if (!name && !machineCode) continue; // Empty numbered template row.
      if (!name || !machineCode) { errors.push({ sheet: sheet.sheet, row, message: 'Machine name and Code No are required' }); continue; }
      if (name.length > 120 || machineCode.length > 120) { errors.push({ sheet: sheet.sheet, row, message: 'Machine name or code exceeds 120 characters' }); continue; }
      const codeKey = machineCode.toUpperCase();
      if (seenCodes.has(codeKey)) { errors.push({ sheet: sheet.sheet, row, message: `Duplicate Code No ${machineCode} in workbook` }); continue; }
      seenCodes.add(codeKey);
      const yearText = value(cells[5]);
      const installationYear = yearText ? Number(yearText) : null;
      if (installationYear !== null && (!Number.isInteger(installationYear) || installationYear < 1900 || installationYear > 2100)) { errors.push({ sheet: sheet.sheet, row, message: `Invalid installation year ${yearText}` }); continue; }
      const capacitySize = value(cells[4]) || null;
      const make = value(cells[6]) || null;
      const operationDetails = value(cells[8]) || null;
      if ([capacitySize, make, operationDetails].some((field) => field && field.length > 500)) { errors.push({ sheet: sheet.sheet, row, message: 'Equipment detail exceeds 500 characters' }); continue; }
      rows.push({ sheet: sheet.sheet, row, unit, name, machineCode, capacitySize, installationYear, make, operationDetails });
    }
  }
  return { rows, errors };
}
