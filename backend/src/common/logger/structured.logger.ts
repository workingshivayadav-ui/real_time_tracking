import { LoggerService } from '@nestjs/common';

/**
 * Structured JSON logger for production observability and request tracing.
 */
export class StructuredLogger implements LoggerService {
  private write(level: string, message: unknown, context?: string, meta?: Record<string, unknown>) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      context: context ?? 'Application',
      message: typeof message === 'string' ? message : JSON.stringify(message),
      ...(meta ?? {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  log(message: unknown, context?: string) {
    this.write('info', message, context);
  }

  error(message: unknown, trace?: string, context?: string) {
    this.write('error', message, context, trace ? { trace } : undefined);
  }

  warn(message: unknown, context?: string) {
    this.write('warn', message, context);
  }

  debug(message: unknown, context?: string) {
    if (process.env.NODE_ENV !== 'production') {
      this.write('debug', message, context);
    }
  }

  verbose(message: unknown, context?: string) {
    if (process.env.NODE_ENV !== 'production') {
      this.write('verbose', message, context);
    }
  }
}

