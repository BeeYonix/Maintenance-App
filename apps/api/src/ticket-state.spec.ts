import { canTransition } from './ticket-state';
import type { TicketStatus } from '@prisma/client';

const statuses: TicketStatus[] = ['RAISED', 'ACCEPTED', 'REPAIR_IN_PROGRESS', 'RESOLVED_BY_TECH', 'CLOSED'];

describe('ticket state machine', () => {
  it.each([
    ['RAISED', 'ACCEPTED'],
    ['ACCEPTED', 'REPAIR_IN_PROGRESS'],
    ['REPAIR_IN_PROGRESS', 'RESOLVED_BY_TECH'],
    ['RESOLVED_BY_TECH', 'CLOSED'],
  ] as const)('allows %s -> %s', (from, to) => expect(canTransition(from, to)).toBe(true));

  it('rejects every other state jump, including reopening a closed ticket', () => {
    for (const from of statuses) for (const to of statuses) {
      const allowed = (from === 'RAISED' && to === 'ACCEPTED')
        || (from === 'ACCEPTED' && to === 'REPAIR_IN_PROGRESS')
        || (from === 'REPAIR_IN_PROGRESS' && to === 'RESOLVED_BY_TECH')
        || (from === 'RESOLVED_BY_TECH' && to === 'CLOSED');
      expect(canTransition(from, to)).toBe(allowed);
    }
  });
});
