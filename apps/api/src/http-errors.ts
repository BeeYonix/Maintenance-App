import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ZodError } from 'zod';
import type { Request, Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    if (error instanceof ZodError) {
      response.status(400).json({ code: 'VALIDATION_ERROR', message: 'Request validation failed', details: error.issues.map(({ path, message }) => ({ path, message })) });
      return;
    }
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const payload = error.getResponse();
      const body = typeof payload === 'string' ? { message: payload } : payload as Record<string, unknown>;
      response.status(status).json({ code: body.code ?? 'REQUEST_ERROR', message: body.message ?? error.message, ...(body.details ? { details: body.details } : {}), path: request.url });
      return;
    }
    this.logger.error(error instanceof Error ? error.stack : String(error));
    response.status(500).json({ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' });
  }
}
