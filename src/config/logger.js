import pino from 'pino';

const logger = pino({
  level: process.env.NODE_ENV === 'production' ? 'info' : process.env.LOG_LEVEL || 'info',
  redact: {
    paths: [
      'req.headers.authorization', 'req.headers.cookie', 'headers.authorization', 'headers.cookie',
      '*.password', '*.passwordHash', '*.refreshToken', '*.accessToken', '*.token',
      '*.email', '*.phone', '*.fullName',
      '*.emailVerificationTokenHash', '*.refreshTokenHash', '*.serviceRoleKey', '*.secretAccessKey', '*.apiKey',
      'config.jwt.secret', 'config.jwt.refreshSecret', 'config.supabase.serviceRoleKey',
    ],
    censor: '[REDACTED]',
  },
  transport: process.env.NODE_ENV !== 'production' ? {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'SYS:standard',
      ignore: 'pid,hostname',
    },
  } : undefined,
});

export default logger;
