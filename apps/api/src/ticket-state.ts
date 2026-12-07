import { ConflictException } from '@nestjs/common';
import type { TicketStatus } from '@prisma/client';

const transitions: Record<TicketStatus, TicketStatus[]> = {
  RAISED: ['ACCEPTED'],
  ACCEPTED: ['REPAIR_IN_PROGRESS'],
  REPAIR_IN_PROGRESS: ['RESOLVED_BY_TECH'],
  RESOLVED_BY_TECH: ['CLOSED'],
  CLOSED: [],
};

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return transitions[from].includes(to);
}

export function assertTicketTransition(from: TicketStatus, to: TicketStatus): void {
  if (!canTransition(from, to)) throw new ConflictException({ code: 'INVALID_TICKET_TRANSITION', message: `Cannot move a ticket from ${from} to ${to}` });
}
