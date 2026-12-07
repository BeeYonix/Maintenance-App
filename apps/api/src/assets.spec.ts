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
