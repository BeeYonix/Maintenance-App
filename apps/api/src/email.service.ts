import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import nodemailer from 'nodemailer';

@Injectable()
export class EmailService {
  private readonly transport = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;

  async ensureAvailable(): Promise<void> {
    if (!this.transport) {
      if (process.env.NODE_ENV === 'production') throw new ServiceUnavailableException('Organization signup needs a working email sender. Please contact the administrator.');
      return;
    }
    try { await this.transport.verify(); }
    catch { throw new ServiceUnavailableException('Organization signup needs a working email sender. Please contact the administrator.'); }
  }

  async send(to: string, subject: string, link: string): Promise<void> {
    if (this.transport) {
      await this.transport.sendMail({ from: process.env.MAIL_FROM ?? 'Breakdown Buddy <no-reply@localhost>', to, subject, text: link });
      return;
    }
    if (process.env.NODE_ENV === 'production') throw new Error('SMTP_URL is required in production');
    console.info(`[development email] ${to} — ${subject}: ${link}`);
  }
}
