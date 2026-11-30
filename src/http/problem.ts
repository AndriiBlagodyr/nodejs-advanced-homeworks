import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

export type ProblemBody = {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
};

export function problemBody(status: number, detail: string, instance: string): ProblemBody {
  return {
    type: 'about:blank',
    title: TITLES[status] ?? 'Error',
    status,
    detail,
    instance,
  };
}

/** Writes RFC 7807 without letting Express append a charset the contract does not declare. */
export function writeProblem(res: Response, status: number, detail: string, instance: string): void {
  const body = JSON.stringify(problemBody(status, detail, instance));
  res.status(status);
  res.setHeader('Content-Type', 'application/problem+json');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

export function detailOf(exception: unknown): string {
  if (exception instanceof HttpException) {
    const body = exception.getResponse();
    if (typeof body === 'string' && body.trim()) return body;
    if (body && typeof body === 'object' && 'message' in body) {
      const message = (body as { message: unknown }).message;
      if (typeof message === 'string' && message.trim()) return message;
      if (Array.isArray(message)) {
        const parts = message.filter((part): part is string => typeof part === 'string' && part.trim() !== '');
        if (parts.length > 0) return parts.join('; ');
      }
    }
    return TITLES[exception.getStatus()] ?? 'Error';
  }
  return 'Internal Server Error';
}

/**
 * OpenAPI marks Idempotency-Key required on POST /orders. Middleware runs
 * before the auth guard, so a missing header is 400 rather than 401.
 */
export function requireIdempotencyKey(req: Request, res: Response, next: NextFunction): void {
  const key = req.header('idempotency-key');
  if (!key || key.trim() === '') {
    writeProblem(res, HttpStatus.BAD_REQUEST, 'Idempotency-Key header is required', req.originalUrl || req.url);
    return;
  }
  if (key.trim().length > 255) {
    writeProblem(
      res,
      HttpStatus.BAD_REQUEST,
      'Idempotency-Key must be at most 255 characters',
      req.originalUrl || req.url,
    );
    return;
  }
  next();
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') return;
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    if (res.headersSent) return;
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    writeProblem(res, status, detailOf(exception), req.originalUrl || req.url);
  }
}
