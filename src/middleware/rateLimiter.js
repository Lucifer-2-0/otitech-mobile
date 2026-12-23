import rateLimit from 'express-rate-limit';
import config from '../config/index.js';

export const rateLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.maxRequests,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests, please try again later',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path.startsWith('/health'),
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many login attempts, please try again later',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const sellerRegistrationRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many seller account creation attempts, please try again later',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const mediaUploadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many upload attempts, please wait a minute',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const adminWriteRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many admin write requests, please slow down',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const apiStrictRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests, please try again later',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const contactFormRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many contact form submissions, please try again later',
    },
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Login throttling uses the auth router's rate limiter; avoid an unbounded
// process-local map that resets on restart and cannot coordinate across machines.
export const bruteForceProtection = (req, res, next) => next();
export const resetLoginAttempts = () => {};

export default {
  rateLimiter,
  authRateLimiter,
  sellerRegistrationRateLimiter,
  mediaUploadRateLimiter,
  adminWriteRateLimiter,
  apiStrictRateLimiter,
  contactFormRateLimiter,
  bruteForceProtection,
  resetLoginAttempts,
};
