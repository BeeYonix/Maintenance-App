import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors, ConflictException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import { assetCategorySchema, createAssetSchema, updateAssetSchema } from '@maintenance/shared';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AccessGuard, CurrentUser, SiteAccessGuard } from './guards';
import type { Principal } from './guards';
import { PrismaService } from './prisma.service';
import { parseCsv, CsvParseError } from './csv';
import { PlanLimit, PlanLimitsGuard } from './plan-limits';

const querySchema = z.object({ siteCode: z.string().trim().min(2).max(16).optional() }).strict();
const MAX_CSV_BYTES = 1_048_576;
const assetSelect = {
  id: true, name: true, description: true, qrCodeValue: true, status: true, siteId: true,
  site: { select: { name: true, code: true } },
  category: { select: { id: true, name: true, code: true } },
} as const;

function canManage(user: Principal) {
  if (!['OWNER', 'ADMIN', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
}

@Injectable()
export class AssetsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: Principal, query: unknown) {
    const { siteCode } = querySchema.parse(query);
    return this.prisma.tenant(user.orgId, async (tx) => {
      let siteIds = user.allSites ? undefined : user.siteIds;
      if (siteCode) {
        const site = await tx.site.findFirst({ where: { organizationId: user.orgId, code: siteCode.toUpperCase() }, select: { id: true } });
        if (!site) return [];
        if (!user.allSites && !user.siteIds.includes(site.id)) throw new ForbiddenException();
        siteIds = [site.id];
      }
      return tx.asset.findMany({ where: { organizationId: user.orgId, ...(siteIds ? { siteId: { in: siteIds } } : {}) }, orderBy: [{ site: { name: 'asc' } }, { name: 'asc' }], select: assetSelect });
    });
  }

  async get(user: Principal, assetId: string) {
    const asset = await this.prisma.tenant(user.orgId, (tx) => tx.asset.findFirst({ where: { id: assetId, organizationId: user.orgId }, select: assetSelect }));
    if (!asset) throw new NotFoundException();
    return asset;
  }

  async create(user: Principal, input: unknown) {
    canManage(user);
    const data = createAssetSchema.parse(input);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const site = await tx.site.findFirst({ where: { organizationId: user.orgId, code: data.siteCode.toUpperCase() }, select: { id: true } });
      if (!site || (!user.allSites && !user.siteIds.includes(site.id))) throw new NotFoundException('Site not found or not accessible');
      if (data.categoryId && !await tx.assetCategory.findFirst({ where: { id: data.categoryId, organizationId: user.orgId }, select: { id: true } })) throw new BadRequestException('Category not found');
      const id = randomUUID();
      return tx.asset.create({ data: { id, organizationId: user.orgId, siteId: site.id, name: data.name, description: data.description, categoryId: data.categoryId, qrCodeValue: `maintenance://asset/${id}` }, select: assetSelect });
    });
  }

  async update(user: Principal, assetId: string, input: unknown) {
    canManage(user);
    const data = updateAssetSchema.parse(input);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const asset = await tx.asset.findFirst({ where: { id: assetId, organizationId: user.orgId }, select: { id: true } });
      if (!asset) throw new NotFoundException();
      if (data.categoryId && !await tx.assetCategory.findFirst({ where: { id: data.categoryId, organizationId: user.orgId }, select: { id: true } })) throw new BadRequestException('Category not found');
      return tx.asset.update({ where: { id: assetId }, data, select: assetSelect });
    });
  }

  async remove(user: Principal, assetId: string) {
    canManage(user);
    try {
      return await this.prisma.tenant(user.orgId, async (tx) => {
        const result = await tx.asset.deleteMany({ where: { id: assetId, organizationId: user.orgId } });
        if (!result.count) throw new NotFoundException();
        return { deleted: true };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw new ConflictException('Delete linked tickets before deleting the asset');
      throw error;
    }
  }

  async importCsv(user: Principal, file: { buffer: Buffer; size: number; mimetype: string; originalname: string } | undefined) {
    canManage(user);
    if (!file) throw new BadRequestException('Upload a CSV file in the file field');
    if (file.size > MAX_CSV_BYTES || !file.originalname.toLowerCase().endsWith('.csv')) throw new BadRequestException('CSV must be a .csv file smaller than 1 MB');
    let rows: string[][];
    try { rows = parseCsv(file.buffer.toString('utf8')); }
    catch (error) { if (error instanceof CsvParseError) throw new BadRequestException({ code: 'INVALID_CSV', message: error.message }); throw error; }
    if (rows.length < 2) throw new BadRequestException('CSV needs a header and at least one data row');
    const headers = rows[0]!.map((header) => header.trim().toLowerCase());
    const allowed = ['site_code', 'name', 'category_code', 'description'];
    if (new Set(headers).size !== headers.length || !headers.includes('site_code') || !headers.includes('name') || headers.some((header) => !allowed.includes(header))) {
      throw new BadRequestException('CSV headers must include site_code and name, with optional category_code and description');
    }
    const column = (cells: string[], name: string) => {
      const index = headers.indexOf(name);
      return index < 0 ? '' : (cells[index] ?? '').trim();
    };
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const imported: { id: string; name: string; siteCode: string; qrCodeValue: string }[] = [];
      const errors: { row: number; message: string }[] = [];
      const subscription = await tx.subscription.findUnique({ where: { organizationId: user.orgId }, include: { plan: { select: { maxAssets: true } } } });
      const assetLimit = subscription?.plan.maxAssets ?? null;
      const existingAssets = assetLimit === null ? 0 : await tx.asset.count({ where: { organizationId: user.orgId } });
      for (const [index, cells] of rows.slice(1).entries()) {
        const rowNumber = index + 2;
        if (cells.every((cell) => cell.trim() === '')) continue;
        if (cells.length !== headers.length) { errors.push({ row: rowNumber, message: `Expected ${headers.length} columns but found ${cells.length}` }); continue; }
        const name = column(cells, 'name');
        const siteCode = column(cells, 'site_code').toUpperCase();
        if (!name || !siteCode) { errors.push({ row: rowNumber, message: 'name and site_code are required' }); continue; }
        const site = await tx.site.findFirst({ where: { organizationId: user.orgId, code: siteCode }, select: { id: true } });
        if (!site || (!user.allSites && !user.siteIds.includes(site.id))) { errors.push({ row: rowNumber, message: `Unknown or inaccessible site_code ${siteCode}` }); continue; }
        let categoryId: string | undefined;
        const categoryCode = column(cells, 'category_code').toUpperCase();
        if (categoryCode) {
          const category = await tx.assetCategory.findFirst({ where: { organizationId: user.orgId, code: categoryCode }, select: { id: true } });
          if (!category) { errors.push({ row: rowNumber, message: `Unknown category_code ${categoryCode}` }); continue; }
          categoryId = category.id;
        }
        if (name.length > 120 || column(cells, 'description').length > 2000) { errors.push({ row: rowNumber, message: 'name exceeds 120 or description exceeds 2000 characters' }); continue; }
        if (assetLimit !== null && existingAssets + imported.length >= assetLimit) { errors.push({ row: rowNumber, message: 'The organization has reached its asset limit' }); continue; }
        const id = randomUUID();
        await tx.asset.create({ data: { id, organizationId: user.orgId, siteId: site.id, name, description: column(cells, 'description') || null, categoryId, qrCodeValue: `maintenance://asset/${id}` } });
        imported.push({ id, name, siteCode, qrCodeValue: `maintenance://asset/${id}` });
      }
      return { created: imported.length, imported, errors };
    });
    return result;
  }

  async listCategories(user: Principal) {
    return this.prisma.tenant(user.orgId, (tx) => tx.assetCategory.findMany({ where: { organizationId: user.orgId }, orderBy: { name: 'asc' } }));
  }

  async createCategory(user: Principal, input: unknown) {
    canManage(user);
    const data = assetCategorySchema.parse(input);
    return this.prisma.tenant(user.orgId, (tx) => tx.assetCategory.create({ data: { organizationId: user.orgId, name: data.name, code: data.code.toUpperCase() } }));
  }

  async updateCategory(user: Principal, id: string, input: unknown) {
    canManage(user);
    const data = assetCategorySchema.partial().strict().refine((value) => Object.keys(value).length > 0).parse(input);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const found = await tx.assetCategory.findFirst({ where: { id, organizationId: user.orgId } });
      if (!found) throw new NotFoundException();
      return tx.assetCategory.update({ where: { id }, data: { ...data, code: data.code?.toUpperCase() } });
    });
  }

  async removeCategory(user: Principal, id: string) {
    canManage(user);
    return this.prisma.tenant(user.orgId, async (tx) => {
      const result = await tx.assetCategory.deleteMany({ where: { id, organizationId: user.orgId } });
      if (!result.count) throw new NotFoundException();
      return { deleted: true };
    });
  }
}

@Controller('assets')
@UseGuards(AccessGuard, SiteAccessGuard, PlanLimitsGuard)
export class AssetsController {
  constructor(private readonly assets: AssetsService) {}
  @Get() list(@CurrentUser() user: Principal, @Query() query: unknown) { return this.assets.list(user, query); }
  @Post() @PlanLimit('assets') create(@CurrentUser() user: Principal, @Body() body: unknown) { return this.assets.create(user, body); }
  @Post('import') @PlanLimit('assets') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_CSV_BYTES } })) import(@CurrentUser() user: Principal, @UploadedFile() file: { buffer: Buffer; size: number; mimetype: string; originalname: string } | undefined) { return this.assets.importCsv(user, file); }
  @Get(':assetId') get(@CurrentUser() user: Principal, @Param('assetId') id: string) { return this.assets.get(user, id); }
  @Patch(':assetId') update(@CurrentUser() user: Principal, @Param('assetId') id: string, @Body() body: unknown) { return this.assets.update(user, id, body); }
  @Delete(':assetId') remove(@CurrentUser() user: Principal, @Param('assetId') id: string) { return this.assets.remove(user, id); }
}

@Controller('asset-categories')
@UseGuards(AccessGuard)
export class AssetCategoriesController {
  constructor(private readonly assets: AssetsService) {}
  @Get() list(@CurrentUser() user: Principal) { return this.assets.listCategories(user); }
  @Post() create(@CurrentUser() user: Principal, @Body() body: unknown) { return this.assets.createCategory(user, body); }
  @Patch(':id') update(@CurrentUser() user: Principal, @Param('id') id: string, @Body() body: unknown) { return this.assets.updateCategory(user, id, body); }
  @Delete(':id') remove(@CurrentUser() user: Principal, @Param('id') id: string) { return this.assets.removeCategory(user, id); }
}
