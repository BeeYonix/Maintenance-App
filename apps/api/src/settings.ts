import { Body, Controller, Get, Param, Patch, UseGuards, ForbiddenException, NotFoundException } from '@nestjs/common';
import { siteWorkflowSettingsSchema, workflowSettingsSchema, resolveWorkflowSettings, type SiteWorkflowOverrides, type WorkflowSettings } from '@maintenance/shared';
import { Prisma } from '@prisma/client';
import { AccessGuard, CurrentUser, SiteAccessGuard } from './guards';
import type { Principal } from './guards';
import { PrismaService } from './prisma.service';

function canManage(user: Principal) {
  if (!['OWNER', 'ADMIN', 'SITE_MANAGER'].includes(user.role)) throw new ForbiddenException();
}

@Controller('organization/settings')
@UseGuards(AccessGuard)
export class OrganizationSettingsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async get(@CurrentUser() user: Principal) {
    const settings = await this.prisma.tenant(user.orgId, (tx) => tx.organizationSettings.findUnique({ where: { organizationId: user.orgId } }));
    const org = settings ?? { ...resolveWorkflowSettings(null, null), organizationId: user.orgId };
    return { settings: org, effective: resolveWorkflowSettings(null, org as Partial<WorkflowSettings>) };
  }

  @Patch()
  async update(@CurrentUser() user: Principal, @Body() input: unknown) {
    if (!['OWNER', 'ADMIN'].includes(user.role)) throw new ForbiddenException();
    const data = workflowSettingsSchema.parse(input);
    const settings = await this.prisma.tenant(user.orgId, (tx) => tx.organizationSettings.upsert({
      where: { organizationId: user.orgId }, create: { organizationId: user.orgId, ...data }, update: data,
    }));
    return { settings, effective: resolveWorkflowSettings(null, settings as Partial<WorkflowSettings>) };
  }
}

@Controller('sites/:siteId/settings')
@UseGuards(AccessGuard, SiteAccessGuard)
export class SiteSettingsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async get(@CurrentUser() user: Principal, @Param('siteId') siteId: string) {
    const result = await this.prisma.tenant(user.orgId, async (tx) => {
      const [site, organization, overrides] = await Promise.all([
        tx.site.findFirst({ where: { id: siteId, organizationId: user.orgId }, select: { id: true, name: true, code: true } }),
        tx.organizationSettings.findUnique({ where: { organizationId: user.orgId } }),
        tx.siteSettings.findFirst({ where: { organizationId: user.orgId, siteId } }),
      ]);
      return { site, organization, overrides };
    });
    if (!result.site) throw new NotFoundException();
    return {
      settings: result.overrides ?? {},
      effective: resolveWorkflowSettings(result.overrides as SiteWorkflowOverrides | null, result.organization as Partial<WorkflowSettings> | null),
    };
  }

  @Patch()
  async update(@CurrentUser() user: Principal, @Param('siteId') siteId: string, @Body() input: unknown) {
    canManage(user);
    const data = siteWorkflowSettingsSchema.parse(input);
    const { customLabels, ...scalarOverrides } = data;
    const jsonOverride = customLabels === null ? { customLabels: Prisma.DbNull } : customLabels === undefined ? {} : { customLabels };
    const createData = { organizationId: user.orgId, siteId, ...scalarOverrides, ...jsonOverride } satisfies Prisma.SiteSettingsUncheckedCreateInput;
    const updateData = { ...scalarOverrides, ...jsonOverride } satisfies Prisma.SiteSettingsUncheckedUpdateInput;
    const settings = await this.prisma.tenant(user.orgId, async (tx) => {
      const site = await tx.site.findFirst({ where: { id: siteId, organizationId: user.orgId }, select: { id: true } });
      if (!site) return null;
      return tx.siteSettings.upsert({
        where: { siteId },
        create: createData,
        update: updateData,
      });
    });
    if (!settings) throw new NotFoundException();
    const organization = await this.prisma.tenant(user.orgId, (tx) => tx.organizationSettings.findUnique({ where: { organizationId: user.orgId } }));
    return { settings, effective: resolveWorkflowSettings(settings as SiteWorkflowOverrides, organization as Partial<WorkflowSettings> | null) };
  }
}
