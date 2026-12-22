import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Worker } from 'bullmq';
import type { Job } from 'bullmq';
import { NotificationService, type TicketNotice } from './notification.service';
import { redisConnection, TICKET_QUEUE, TicketQueueService } from './ticket-queue.service';

@Injectable()
export class TicketTimersProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TicketTimersProcessor.name);
  private worker?: Worker;

  constructor(private readonly notifications: NotificationService, private readonly ticketQueue: TicketQueueService) {}

  async onModuleInit() {
    const queue = this.ticketQueue.queue;
    this.worker = new Worker(TICKET_QUEUE, (job) => this.process(job), { connection: redisConnection(), concurrency: 10 });
    this.worker.on('failed', (job, error) => {
      this.logger.error(`Timer job ${job?.name ?? 'unknown'} failed: ${error.message}`);
      if (job?.name === 'push_notification' && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        const { notice, groupKey } = job.data as { notice: TicketNotice; groupKey: string };
        void this.notifications.releasePushQueue(notice.organizationId, groupKey).catch((releaseError: unknown) => this.logger.error(`Could not release failed push marker: ${String(releaseError)}`));
      }
    });
    await queue.add('startup_recovery', {}, { jobId: 'startup_recovery', attempts: 5, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: true, removeOnFail: true });
    await queue.upsertJobScheduler('periodic_recovery', { every: 60_000 }, { name: 'periodic_recovery', data: {}, opts: { attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: true, removeOnFail: true } });
  }

  async onModuleDestroy() { await this.worker?.close(); }

  private async process(job: Job): Promise<void> {
    switch (job.name) {
      case 'acceptance_timeout':
        await this.notifications.handleAcceptanceTimeout(job.data as TicketNotice);
        break;
      case 'eta_overrun':
        await this.notifications.handleEtaOverrun(job.data as TicketNotice);
        break;
      case 'startup_recovery':
      case 'periodic_recovery':
        await this.notifications.recovery();
        break;
      case 'critical_email_fallback':
        await this.notifications.handleCriticalEmail(job.data.organizationId as string, job.data.groupKey as string);
        break;
      case 'push_receipts':
        await this.notifications.handlePushReceipts(job.data.organizationId as string, job.data.receiptRefs as { id: string; token: string }[]);
        break;
      case 'push_notification':
        await this.notifications.sendPushJob(job.data.notice as TicketNotice, job.data.groupKey as string);
        break;
      default:
        this.logger.warn(`Ignoring unknown timer job: ${job.name}`);
    }
  }
}
