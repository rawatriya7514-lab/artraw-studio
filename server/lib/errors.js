export class HttpError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
      },
    };
  }
}

export const badRequest = (message, details) => new HttpError(400, 'BAD_REQUEST', message, details);
export const notFound = (message = 'Not found') => new HttpError(404, 'NOT_FOUND', message);
export const unsupportedMedia = (message, details) =>
  new HttpError(415, 'UNSUPPORTED_MEDIA', message, details);
export const tooLarge = (message) => new HttpError(413, 'PAYLOAD_TOO_LARGE', message);
export const unavailable = (message, details) => new HttpError(503, 'UNAVAILABLE', message, details);

/** Wraps async route handlers for Express 5 (sync throws are already handled). */
export const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);
