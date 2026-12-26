import { Request, Response, NextFunction } from 'express';

export class AppError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }

  if (err?.code === 'P2002') {
    const target = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : 'record';
    res.status(409).json({ error: `A record with this ${target} already exists.` });
    return;
  }

  if (err?.code === 'P2025') {
    res.status(404).json({ error: 'Requested record was not found.' });
    return;
  }

  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Malformed JSON request body.' });
    return;
  }

  console.error('Unhandled server error:', err);
  res.status(500).json({
    error: 'An unexpected server error occurred. Please try again.',
  });
}
