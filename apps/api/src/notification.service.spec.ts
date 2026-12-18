import { NotificationService } from './notification.service';
import type { Principal } from './guards';
import type { PrismaService } from './prisma.service';
import type { EmailService } from './email.service';
import type { NotificationsGateway } from './notifications.gateway';
import type { TicketQueueService } from './ticket-queue.service';

describe('Android ticket push', () => {
  it('uses the buzzer channel only for technician offers and never requests a full-screen intent', async () => {
    const send = jest.fn().mockResolvedValue('sent');
    const tx = {
      notificationPreference: { findMany: jest.fn().mockResolvedValue([]) },
      deviceToken: { findMany: jest.fn().mockResolvedValue([
        { membershipId: 'technician', expoPushToken: 'tech-token-'.padEnd(60, 'a'), platform: 'android' },
        { membershipId: 'owner', expoPushToken: 'owner-token-'.padEnd(60, 'b'), platform: 'android' },
      ]) },
    };
    const prisma = { tenant: jest.fn((_orgId: string, work: (client: typeof tx) => Promise<unknown>) => work(tx)) } as unknown as PrismaService;
    const service = new NotificationService(prisma, {} as EmailService, {} as NotificationsGateway, {} as TicketQueueService);
    Reflect.set(service, 'expo', { isExpoPushToken: () => false, chunkPushNotifications: () => [] });
    Reflect.set(service, 'fcm', { send });

    await Reflect.get(service, 'sendPush').call(service,
      { organizationId: 'org', siteId: 'site', ticketId: 'ticket', event: 'created' },
      { event: 'ticket.created', title: 'New ticket', body: 'Machine stopped', priority: 'NORMAL', pushRoles: ['TECHNICIAN', 'OWNER'] },
      [
        { id: 'technician', role: 'TECHNICIAN', name: null, email: 'tech@example.test', assignedSiteIds: ['site'], allSites: false },
        { id: 'owner', role: 'OWNER', name: null, email: 'owner@example.test', assignedSiteIds: [], allSites: true },
      ],
    );

    expect(send).toHaveBeenCalledTimes(2);
    const messages = send.mock.calls.map(([message]) => message);
    expect(messages.find((message) => message.token.startsWith('tech-token')).android.notification).toMatchObject({ channelId: 'TicketAlertsV2', sound: 'ticket_alert_notification', visibility: 'public' });
    expect(messages.find((message) => message.token.startsWith('owner-token')).android.notification.channelId).toBe('Normal');
    expect(messages.every((message) => message.android.notification.fullScreenIntent === undefined)).toBe(true);
  });
});

describe('notification acknowledgement', () => {
  it('allows only one owner to acknowledge a shared critical alert', async () => {
    let acknowledgedAt: Date | null = null;
    let acknowledgedByMembershipId: string | null = null;
    const tx = {
      notification: {
        findFirst: jest.fn(({ where }: { where: { membershipId: string } }) => Promise.resolve({
          id: `alert-${where.membershipId}`, membershipId: where.membershipId, groupKey: 'escalated-ticket-1',
          priority: 'CRITICAL', siteId: 'site-1', membership: { role: 'OWNER' },
        })),
        updateMany: jest.fn(({ data }: { data: { acknowledgedByMembershipId: string; acknowledgedAt: Date } }) => {
          if (acknowledgedAt) return Promise.resolve({ count: 0 });
          acknowledgedAt = data.acknowledgedAt;
          acknowledgedByMembershipId = data.acknowledgedByMembershipId;
          return Promise.resolve({ count: 2 });
        }),
        findMany: jest.fn(() => Promise.resolve([{ acknowledgedAt, acknowledgedByMembershipId }])),
      },
    };
    const prisma = { tenant: jest.fn((_orgId: string, work: (client: typeof tx) => Promise<unknown>) => work(tx)) } as unknown as PrismaService;
    const gateway = { publishMany: jest.fn(), publish: jest.fn() } as unknown as NotificationsGateway;
    const queue = { queue: { getJob: jest.fn().mockResolvedValue(undefined) } } as unknown as TicketQueueService;
    const service = new NotificationService(prisma, {} as EmailService, gateway, queue);
    const ownerA = { orgId: 'org-1', membershipId: 'owner-a', role: 'OWNER' } as Principal;
    const ownerB = { orgId: 'org-1', membershipId: 'owner-b', role: 'OWNER' } as Principal;

    await Promise.all([service.acknowledge(ownerA, 'alert-owner-a'), service.acknowledge(ownerB, 'alert-owner-b')]);

    const emitted = (gateway.publishMany as jest.Mock).mock.calls.map((call) => call[2] as { changed: boolean });
    expect(emitted.filter((payload) => payload.changed)).toHaveLength(1);
    expect(acknowledgedByMembershipId).toMatch(/^owner-[ab]$/);
    expect(acknowledgedAt).toBeInstanceOf(Date);
  });
});

describe('ticket timer recovery', () => {
  it('logs and publishes an escalation when a raised ticket is due', async () => {
    const deadline = new Date(Date.now() - 1000);
    const tx = {
      ticket: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUniqueOrThrow: jest.fn().mockResolvedValue({ acceptDeadlineAt: deadline }) },
      ticketEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { tenant: jest.fn((_orgId: string, work: (client: typeof tx) => Promise<unknown>) => work(tx)) } as unknown as PrismaService;
    const service = new NotificationService(prisma, {} as EmailService, { publishMany: jest.fn() } as unknown as NotificationsGateway, { queue: { add: jest.fn(), getJob: jest.fn() } } as unknown as TicketQueueService);
    const publish = jest.spyOn(service, 'ticketEvent').mockResolvedValue();

    await service.handleAcceptanceTimeout({ organizationId: 'org-1', siteId: 'site-1', ticketId: 'ticket-1', event: 'escalated' });

    expect(tx.ticketEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'ACCEPTANCE_ESCALATED' }) }));
    expect(publish).toHaveBeenCalledWith({ organizationId: 'org-1', siteId: 'site-1', ticketId: 'ticket-1', event: 'escalated' });
  });

  it('escalates only while the ticket is still raised at its acceptance deadline', async () => {
    const deadline = new Date('2026-12-04T00:01:00Z');
    const tx = {
      ticket: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), findUniqueOrThrow: jest.fn().mockResolvedValue({ acceptDeadlineAt: deadline }) },
      ticketEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { tenant: jest.fn((_orgId: string, work: (client: typeof tx) => Promise<unknown>) => work(tx)) } as unknown as PrismaService;
    const service = new NotificationService(prisma, {} as EmailService, { publishMany: jest.fn() } as unknown as NotificationsGateway, { queue: { add: jest.fn(), getJob: jest.fn() } } as unknown as TicketQueueService);
    const publish = jest.spyOn(service, 'ticketEvent').mockResolvedValue();

    await service.handleAcceptanceTimeout({ organizationId: 'org-1', siteId: 'site-1', ticketId: 'ticket-1', event: 'escalated' });

    expect(tx.ticket.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'RAISED', isEscalated: false }) }));
    expect(tx.ticketEvent.create).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('rebuilds acceptance and ETA jobs for unfinished tickets after restart', async () => {
    const future = new Date(Date.now() + 30_000);
    const tx = {
      ticket: { findMany: jest.fn().mockResolvedValue([
        { id: 'ticket-raised', siteId: 'site-1', status: 'RAISED', acceptDeadlineAt: future, etaAt: null },
        { id: 'ticket-repair', siteId: 'site-2', status: 'REPAIR_IN_PROGRESS', acceptDeadlineAt: future, etaAt: future },
      ]) },
      notification: { findFirst: jest.fn().mockResolvedValue({ id: 'existing-raised-notification' }), findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const add = jest.fn().mockResolvedValue({});
    const prisma = {
      organization: { findMany: jest.fn().mockResolvedValue([{ id: 'org-1' }]) },
      tenant: jest.fn((_orgId: string, work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService;
    const service = new NotificationService(prisma, {} as EmailService, { publishMany: jest.fn() } as unknown as NotificationsGateway, { queue: { add, getJob: jest.fn() } } as unknown as TicketQueueService);

    await service.recovery();

    expect(add).toHaveBeenCalledWith('acceptance_timeout', expect.objectContaining({ ticketId: 'ticket-raised' }), expect.objectContaining({ delay: expect.any(Number) }));
    expect(add).toHaveBeenCalledWith('eta_overrun', expect.objectContaining({ ticketId: 'ticket-repair' }), expect.objectContaining({ delay: expect.any(Number) }));
  });
});
