import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from './prisma.service';
import { AuthController, AuthService } from './auth';
import { SitesController, SitesService, InvitationsController } from './sites';
import { EmailService } from './email.service';
import { AccessGuard, RolesGuard, OwnerGuard, SiteAccessGuard } from './guards';
import { OwnersService } from './owners.service';
import { AssetsController, AssetCategoriesController, AssetsService } from './assets';
import { LikelyCausesController, OrganizationSettingsController, SiteSettingsController } from './settings';
import { PlanLimitsGuard } from './plan-limits';
import { UsersController } from './users';
import { TicketsController, TicketsService } from './tickets';
import { NotificationService } from './notification.service';
import { S3StorageService, StorageService } from './storage.service';
import { NotificationsController, NotificationPreferencesController, DeviceTokensController } from './notifications';
import { NotificationsGateway } from './notifications.gateway';
import { TicketTimersProcessor } from './ticket-timers.processor';
import { TicketQueueService } from './ticket-queue.service';
import { DashboardController, DashboardService } from './dashboard';
import { ApprovalsController, ApprovalsService, BillingController } from './approvals';
import { SuperAdminController, SuperAdminGuard } from './admin';
import { OrganizationBrandingController, OrganizationBrandingService } from './organization-branding';
import { WhatsAppService } from './whatsapp.service';
import { WhatsAppController } from './whatsapp.controller';
import { PhoneCodesService } from './phone-codes';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController, SitesController, InvitationsController, UsersController, AssetsController, AssetCategoriesController, OrganizationSettingsController, LikelyCausesController, OrganizationBrandingController, WhatsAppController, SiteSettingsController, TicketsController, NotificationsController, NotificationPreferencesController, DeviceTokensController, DashboardController, ApprovalsController, BillingController, SuperAdminController],
  providers: [PrismaService, AuthService, SitesService, OwnersService, AssetsService, TicketsService, EmailService, WhatsAppService, PhoneCodesService, NotificationService, NotificationsGateway, TicketQueueService, TicketTimersProcessor, DashboardService, ApprovalsService, OrganizationBrandingService, SuperAdminGuard, S3StorageService, { provide: StorageService, useExisting: S3StorageService }, AccessGuard, RolesGuard, OwnerGuard, SiteAccessGuard, PlanLimitsGuard],
})
export class AppModule {}
