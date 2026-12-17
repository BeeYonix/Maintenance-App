import { isUnitMachineWorkbook, parseUnitMachineWorkbook } from './unit-machine-workbook';

const header = ['Sr. No', 'Name Of Machine and utilities', null, 'Code No', 'Capacity/ Size', 'Year of Instalation', 'Make', null, 'Operation Details'];

describe('unitwise machine workbook', () => {
  it('reads every unit sheet and ignores document headers, blank rows, and approval footers', () => {
    const sheets = [
      { sheet: 'u-1', data: [['SANGAM FASTENERS'], header, [null, null, null, null, null, null, null, 'Size'], [1, 'CNC LATHE', null, 'SFL/M/c-20', 15, 2015, 'GALAXY', null, 'TURNING'], [null, 'PREPARED BY']] },
      { sheet: 'u-2', data: [['SANGAM FASTENERS'], header, [1, 'PRESS', null, 'SFL/M/c-21', null, 2020, 'ACME', null, 'PRESSING']] },
    ];
    expect(isUnitMachineWorkbook(sheets)).toBe(true);
    expect(parseUnitMachineWorkbook(sheets)).toEqual({ rows: [
      { sheet: 'u-1', row: 4, unit: 1, name: 'CNC LATHE', machineCode: 'SFL/M/c-20', capacitySize: '15', installationYear: 2015, make: 'GALAXY', operationDetails: 'TURNING' },
      { sheet: 'u-2', row: 3, unit: 2, name: 'PRESS', machineCode: 'SFL/M/c-21', capacitySize: null, installationYear: 2020, make: 'ACME', operationDetails: 'PRESSING' },
    ], errors: [] });
  });

  it('reports duplicate codes and missing machine codes with sheet and row', () => {
    const result = parseUnitMachineWorkbook([{ sheet: 'u-1', data: [header, [1, 'LATHE', null, 'SFL/M/c-20'], [2, 'PRESS', null, 'sfl/m/C-20'], [3, 'DRILL'], [4, null, null, null]] }]);
    expect(result.rows).toHaveLength(1);
    expect(result.errors).toEqual([
      { sheet: 'u-1', row: 3, message: 'Duplicate Code No sfl/m/C-20 in workbook' },
      { sheet: 'u-1', row: 4, message: 'Machine name and Code No are required' },
    ]);
  });
});
