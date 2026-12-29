import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppError } from './app-error';
import { ErrorCode, ErrorCodes } from './error-codes';
import { currentCorrelationId } from '../context/request-context';

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  detail?: string;
  instance?: string;
  correlationId?: string;
  errors?: unknown;
  [extension: string]: unknown;
}

/** RFC 9457 `application/problem+json` for every error leaving the API. */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    const problem = this.toProblem(exception, req);

    if (problem.status >= 500) {
      this.logger.error({ err: exception, correlationId: problem.correlationId }, problem.title);
    }
    if (res.headersSent) return;
    res.status(problem.status).type('application/problem+json').json(problem);
  }

  private toProblem(exception: unknown, req: Request): ProblemDetails {
    const base = { instance: req.originalUrl, correlationId: currentCorrelationId() };

    if (exception instanceof AppError) {
      return {
        type: `https://errors.anytymfly.com/${exception.code}`,
        title: exception.title,
        status: exception.status,
        code: exception.code,
        detail: exception.detail,
        ...exception.extensions,
        ...base,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const code = this.codeForStatus(status);
      const message =
        typeof body === 'object' && body !== null && 'message' in body
          ? (body as { message: unknown }).message
          : body;
      return {
        type: `https://errors.anytymfly.com/${code}`,
        title: ErrorCodes[code].title,
        status,
        code,
        detail: Array.isArray(message) ? 'Request validation failed' : String(message),
        ...(Array.isArray(message) ? { errors: message } : {}),
        ...base,
      };
    }

    return {
      type: 'https://errors.anytymfly.com/INTERNAL',
      title: ErrorCodes.INTERNAL.title,
      status: 500,
      code: 'INTERNAL',
      ...base,
    };
  }

  private codeForStatus(status: number): ErrorCode {
    switch (status) {
      case 400:
      case 422:
        return 'VALIDATION_FAILED';
      case 401:
        return 'UNAUTHENTICATED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 409:
        return 'CONFLICT';
      case 429:
        return 'RATE_LIMITED';
      case 503:
        return 'SERVICE_UNAVAILABLE';
      default:
        return status >= 500 ? 'INTERNAL' : 'VALIDATION_FAILED';
    }
  }
}
