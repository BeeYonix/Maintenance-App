import { BadRequestException } from '@nestjs/common';

export const MAX_TICKET_IMAGE_BYTES = 10 * 1024 * 1024;
export type TicketImage = { buffer: Buffer; size: number; mimetype: string };

export function validateTicketImage(file: TicketImage | undefined): { contentType: string; extension: string } | null {
  if (!file) return null;
  if (file.size <= 0 || file.size > MAX_TICKET_IMAGE_BYTES || file.buffer.byteLength !== file.size) throw new BadRequestException('Photo must be smaller than 10 MB');
  const png = file.buffer.length >= 8 && file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = file.buffer.length >= 3 && file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  const webp = file.buffer.length >= 12 && file.buffer.toString('ascii', 0, 4) === 'RIFF' && file.buffer.toString('ascii', 8, 12) === 'WEBP';
  const actual = png ? { contentType: 'image/png', extension: 'png' }
    : jpeg ? { contentType: 'image/jpeg', extension: 'jpg' }
      : webp ? { contentType: 'image/webp', extension: 'webp' } : null;
  if (!actual || file.mimetype !== actual.contentType) throw new BadRequestException('Photo must be a valid JPEG, PNG, or WebP image');
  return actual;
}
