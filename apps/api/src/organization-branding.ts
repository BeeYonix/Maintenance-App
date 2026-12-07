import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Patch, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AccessGuard, CurrentUser, OwnerGuard } from './guards';
import type { Principal } from './guards';
import { PrismaService } from './prisma.service';
import { StorageService } from './storage.service';

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
type LogoUpload = { buffer: Buffer; size: number; mimetype: string } | undefined;
function logoVersion(key: string | null) { return key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : null; }
const updateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  removeLogo: z.preprocess((value) => value === 'true' ? true : value === 'false' ? false : value, z.boolean().optional()),
}).strict().refine((value) => value.name !== undefined || value.removeLogo === true || value.removeLogo === false);

function validateLogo(file: LogoUpload) {
  if (!file) return null;
  if (file.size <= 0 || file.size > MAX_LOGO_BYTES || file.buffer.byteLength !== file.size) throw new BadRequestException('Logo must be smaller than 2 MB');
  const png = file.buffer.length >= 8 && file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = file.buffer.length >= 3 && file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  const webp = file.buffer.length >= 12 && file.buffer.toString('ascii', 0, 4) === 'RIFF' && file.buffer.toString('ascii', 8, 12) === 'WEBP';
  const image = png ? { contentType: 'image/png', extension: 'png' }
    : jpeg ? { contentType: 'image/jpeg', extension: 'jpg' }
      : webp ? { contentType: 'image/webp', extension: 'webp' } : null;
  if (!image || file.mimetype !== image.contentType) throw new BadRequestException('Logo must be a valid JPEG, PNG, or WebP image');
  return image;
}

@Injectable()
export class OrganizationBrandingService {
  constructor(private readonly prisma: PrismaService, private readonly storage: StorageService) {}

  async get(user: Principal) {
    const organization = await this.prisma.tenant(user.orgId, (tx) => tx.organization.findUnique({ where: { id: user.orgId }, select: { name: true, logoStorageKey: true } }));
    if (!organization) throw new NotFoundException();
    return { name: organization.name, hasLogo: Boolean(organization.logoStorageKey), logoVersion: logoVersion(organization.logoStorageKey), canEdit: user.role === 'OWNER' };
  }

  async logo(user: Principal, response: Response) {
    const key = await this.prisma.tenant(user.orgId, async (tx) => (await tx.organization.findUnique({ where: { id: user.orgId }, select: { logoStorageKey: true } }))?.logoStorageKey);
    if (!key) throw new NotFoundException('No organization logo has been set');
    const image = await this.storage.download(key);
    response.set({ 'Content-Type': image.contentType ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' });
    response.send(image.body);
  }

  async update(user: Principal, input: unknown, file?: LogoUpload) {
    if (user.role !== 'OWNER') throw new ForbiddenException();
    const data = updateSchema.parse(input);
    if (file && data.removeLogo) throw new BadRequestException('Choose a logo or remove the current logo, not both');
    const image = validateLogo(file);
    const current = await this.prisma.tenant(user.orgId, (tx) => tx.organization.findUnique({ where: { id: user.orgId }, select: { name: true, logoStorageKey: true } }));
    if (!current) throw new NotFoundException();
    const nextKey = image && file ? `${user.orgId}/branding/${randomUUID()}.${image.extension}` : null;
    if (nextKey && image && file) await this.storage.upload(nextKey, file.buffer, image.contentType);
    try {
      const organization = await this.prisma.tenant(user.orgId, (tx) => tx.organization.update({
        where: { id: user.orgId },
        data: { ...(data.name !== undefined ? { name: data.name } : {}), ...(nextKey ? { logoStorageKey: nextKey } : data.removeLogo ? { logoStorageKey: null } : {}) },
        select: { name: true, logoStorageKey: true },
      }));
      if (current.logoStorageKey && current.logoStorageKey !== organization.logoStorageKey) await this.storage.remove(current.logoStorageKey).catch(() => undefined);
      return { name: organization.name, hasLogo: Boolean(organization.logoStorageKey), logoVersion: logoVersion(organization.logoStorageKey), canEdit: true };
    } catch (error) {
      if (nextKey) await this.storage.remove(nextKey).catch(() => undefined);
      throw error;
    }
  }
}

@Controller('organization/branding')
@UseGuards(AccessGuard)
export class OrganizationBrandingController {
  constructor(private readonly branding: OrganizationBrandingService) {}

  @Get()
  get(@CurrentUser() user: Principal) { return this.branding.get(user); }

  @Get('logo')
  logo(@CurrentUser() user: Principal, @Res() response: Response) { return this.branding.logo(user, response); }

  @Patch()
  @UseGuards(OwnerGuard)
  @UseInterceptors(FileInterceptor('logo', { limits: { fileSize: MAX_LOGO_BYTES } }))
  update(@CurrentUser() user: Principal, @Body() body: unknown, @UploadedFile() logo?: LogoUpload) { return this.branding.update(user, body, logo); }
}
