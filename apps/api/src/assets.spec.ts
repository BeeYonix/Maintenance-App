import { BadRequestException } from '@nestjs/common';
import { AssetsService } from './assets';

const user = { orgId: '00000000-0000-4000-8000-000000000001', role: 'OWNER', allSites: true, siteIds: [] };

function service() {
  const tx = {
    subscription: { findUnique: jest.fn(async () => null) },
    site: { findFirst: jest.fn(async ({ where }: { where: { code: string } }) => where.code === 'PLANT-A' ? { id: '00000000-0000-4000-8000-000000000002' } : null) },
    assetCategory: { findFirst: jest.fn(async ({ where }: { where: { code: string } }) => where.code === 'MACHINE' ? { id: '00000000-0000-4000-8000-000000000003' } : null) },
    asset: { create: jest.fn(async ({ data }: { data: { id: string; name: string } }) => data) },
  };
  const prisma = { tenant: jest.fn(async (_orgId: string, work: (client: typeof tx) => unknown) => work(tx)) };
  return { assets: new AssetsService(prisma as never), tx };
}

function csvFile(text: string) {
  const buffer = Buffer.from(text);
  return { buffer, size: buffer.byteLength, mimetype: 'text/csv', originalname: 'assets.csv' };
}

describe('AssetsService CSV import', () => {
  it('imports valid rows and returns errors for inaccessible sites, blank names and unknown categories', async () => {
    const { assets, tx } = service();
    const result = await assets.importCsv(user as never, csvFile([
      'site_code,name,category_code,description',
      'PLANT-A,Motor,MACHINE,Main motor',
      'MISSING,Pump,MACHINE,',
      'PLANT-A,,MACHINE,',
      'PLANT-A,Boiler,UNKNOWN,',
    ].join('\n')));
    expect(result.created).toBe(1);
    expect(result.imported).toHaveLength(1);
    expect(result.errors.map((entry) => entry.row)).toEqual([3, 4, 5]);
    expect(tx.asset.create).toHaveBeenCalledTimes(1);
  });

  it('rejects files with a missing site_code column', async () => {
    const { assets } = service();
    await expect(assets.importCsv(user as never, csvFile('name\nPump'))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects non-CSV names and files above the size limit', async () => {
    const { assets } = service();
    await expect(assets.importCsv(user as never, { ...csvFile('name'), originalname: 'assets.txt' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(assets.importCsv(user as never, { ...csvFile('name'), size: 1_048_577 })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('unitwise Excel asset import', () => {
  it('maps each unit tab to its factory, keeps machine details, and skips existing codes', async () => {
    const created: { siteId: string; name: string; machineCode: string; installationYear: number | null }[] = [];
    const tx = {
      site: { findMany: jest.fn(async () => [{ id: 'site-1', name: 'Factory No 1', code: '001' }, { id: 'site-2', name: 'Factory No 2', code: '002' }]) },
      subscription: { findUnique: jest.fn(async () => null) },
      asset: { findMany: jest.fn(async () => [{ machineCode: 'SFL/M/c-20' }]), create: jest.fn(async ({ data }: { data: typeof created[number] }) => { created.push(data); return data; }) },
    };
    const prisma = { tenant: jest.fn(async (_orgId: string, work: (client: typeof tx) => unknown) => work(tx)) };
    const assets = new AssetsService(prisma as never);
    const header = ['Sr. No', 'Name Of Machine and utilities', null, 'Code No'];
    const sheets = [
      { sheet: 'u-1', data: [header, [1, 'OLD LATHE', null, 'SFL/M/c-20']] },
      { sheet: 'u-2', data: [header, [1, 'NEW PRESS', null, 'SFL/M/c-21', '15', 2020, 'ACME', null, 'PRESSING']] },
    ];
    const result = await assets['importUnitMachines'](user as never, sheets);
    expect(result.created).toBe(1);
    expect(result.imported[0]).toMatchObject({ siteCode: '002', machineCode: 'SFL/M/c-21' });
    expect(result.errors).toEqual([{ sheet: 'u-1', row: 2, message: 'Code No SFL/M/c-20 already exists' }]);
    expect(created).toMatchObject([{ siteId: 'site-2', name: 'NEW PRESS', machineCode: 'SFL/M/c-21', installationYear: 2020 }]);
  });
});
