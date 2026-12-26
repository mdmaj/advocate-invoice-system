import type { NextFunction, Request, Response } from 'express'
import { HttpError } from '../utils/httpError.js'

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`))
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const statusCode = error instanceof HttpError ? error.statusCode : 500
  const message =
    error instanceof HttpError
      ? error.message
      : 'Internal server error'

  if (statusCode >= 500) {
    console.error('[advocatedesk-backend] unhandled error', error)
  }

  res.status(statusCode).json({
    error: {
      status: statusCode,
      message,
    },
  })
}
