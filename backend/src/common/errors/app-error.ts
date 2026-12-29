import { ErrorCode, ErrorCodes } from './error-codes';

/** Domain/application error carrying a stable code. Rendered as problem+json. */
export class AppError extends Error {
  readonly status: number;
  readonly title: string;

  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
    readonly extensions?: Record<string, unknown>,
  ) {
    super(detail ?? ErrorCodes[code].title);
    this.status = ErrorCodes[code].status;
    this.title = ErrorCodes[code].title;
  }
}

export const notFound = (code: ErrorCode = 'NOT_FOUND', detail?: string) => new AppError(code, detail);
export const conflict = (code: ErrorCode = 'CONFLICT', detail?: string) => new AppError(code, detail);
export const forbidden = (detail?: string) => new AppError('FORBIDDEN', detail);
