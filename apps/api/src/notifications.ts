import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards, NotFoundException } from '@nestjs/common';
import { AccessGuard, CurrentUser } from './guards';
import type { Principal } from './guards';
import { NotificationService } from './notification.service';
import { PrismaService } from './prisma.service';

@Controller('notifications')
@UseGuards(AccessGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationService) {}
  @Get() list(@CurrentUser() user: Principal, @Query() query: unknown) { return this.notifications.list(user, query); }
  @Post(':id/acknowledge') acknowledge(@CurrentUser() user: Principal, @Param('id') id: string) { return this.notifications.acknowledge(user, id); }
  @Post(':id/claim') claim(@CurrentUser() user: Principal, @Param('id') id: string) { return this.notifications.claim(user, id); }
}

@Controller('notification-preferences')
@UseGuards(AccessGuard)
export class NotificationPreferencesController {
  constructor(private readonly notifications: NotificationService) {}
  @Get() list(@CurrentUser() user: Principal) { return this.notifications.preferences(user); }
  @Put() save(@CurrentUser() user: Principal, @Body() body: unknown) { return this.notifications.savePreferences(user, body); }
}

@Controller('devices')
@UseGuards(AccessGuard)
export class DeviceTokensController {
  constructor(private readonly notifications: NotificationService, private readonly prisma: PrismaService) {}
  @Post('register') register(@CurrentUser() user: Principal, @Body() body: unknown) { return this.notifications.registerDevice(user, body); }
  @Delete(':id') async unregister(@CurrentUser() user: Principal, @Param('id') id: string) {
    const removed = await this.prisma.tenant(user.orgId, (tx) => tx.deviceToken.deleteMany({ where: { id, organizationId: user.orgId, membershipId: user.membershipId } }));
    if (!removed.count) throw new NotFoundException();
    return { removed: true };
  }
}
