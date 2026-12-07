import { BadRequestException } from '@nestjs/common';
import { validateTicketImage } from './ticket-image';

describe('ticket photo validation', () => {
  it('accepts images only when MIME type matches the file signature', () => {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
    expect(validateTicketImage({ buffer: png, size: png.length, mimetype: 'image/png' })).toEqual({ contentType: 'image/png', extension: 'png' });
    expect(() => validateTicketImage({ buffer: png, size: png.length, mimetype: 'image/jpeg' })).toThrow(BadRequestException);
  });

  it('rejects empty, over-limit, and unrecognized files', () => {
    expect(() => validateTicketImage({ buffer: Buffer.alloc(0), size: 0, mimetype: 'image/png' })).toThrow(BadRequestException);
    expect(() => validateTicketImage({ buffer: Buffer.alloc(1), size: 10 * 1024 * 1024 + 1, mimetype: 'image/png' })).toThrow(BadRequestException);
    expect(() => validateTicketImage({ buffer: Buffer.from('not an image'), size: 12, mimetype: 'image/png' })).toThrow(BadRequestException);
  });
});
