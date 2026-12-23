import { Router } from 'express';
import { z } from 'zod';
import { authenticate, authorize } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { adminWriteRateLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import logger from '../config/logger.js';
import { getEmailSettingsForAdmin, saveEmailSettings } from '../services/email-settings.js';
import { sendTestEmail } from '../services/email.js';

const router = Router();

const emailSettingsSchema = z.object({
  fromName: z.string().trim().min(1).max(100).refine((value) => !/[\r\n]/.test(value), 'Sender name must be on one line.'),
  fromAddress: z.string().trim().email().max(255).transform((value) => value.toLowerCase()),
  smtpHost: z.string().trim().min(1).max(253)
    .regex(/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/, 'Enter a valid SMTP host.'),
  smtpPort: z.coerce.number().int().min(1).max(65535),
  smtpUsername: z.string().trim().max(255).refine((value) => !/[\r\n]/.test(value), 'SMTP username must be on one line.'),
  smtpPassword: z.string().max(500).refine((value) => !/[\r\n\0]/.test(value), 'SMTP password contains an invalid character.').optional().default(''),
  smtpEncryption: z.enum(['starttls', 'smtps']),
  clearSmtpPassword: z.boolean().optional().default(false),
}).strict().refine((value) => !(value.clearSmtpPassword && value.smtpPassword), {
  message: 'Enter a replacement password or clear the saved password, not both.',
  path: ['smtpPassword'],
}).refine((value) => !(value.clearSmtpPassword && value.smtpUsername), {
  message: 'Clear the SMTP username when clearing the saved password.',
  path: ['smtpUsername'],
});

const testEmailSchema = z.object({
  recipient: z.string().trim().email().max(255).transform((value) => value.toLowerCase()),
}).strict();

router.use(authenticate, authorize('admin'));

router.get('/', async (req, res, next) => {
  try {
    res.json({ success: true, data: await getEmailSettingsForAdmin() });
  } catch (error) {
    next(error);
  }
});

router.post('/', adminWriteRateLimiter, validate(emailSettingsSchema), async (req, res, next) => {
  try {
    const data = await saveEmailSettings(req.validatedBody);
    res.json({ success: true, data, message: 'Email settings saved.' });
  } catch (error) {
    next(error);
  }
});

router.post('/test', adminWriteRateLimiter, validate(testEmailSchema), async (req, res) => {
  try {
    await sendTestEmail(req.validatedBody.recipient);
    res.json({ success: true, message: 'Test email sent. Check the recipient inbox and spam folder.' });
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 400) {
      return res.status(error.statusCode).json({
        success: false,
        error: { code: error.code, message: error.message },
      });
    }
    logger.warn({ errorName: error.name, errorCode: error.code, responseCode: error.responseCode, command: error.command }, 'Email settings test failed');
    res.status(502).json({
      success: false,
      error: {
        code: 'EMAIL_TEST_FAILED',
        message: 'Test email failed. Check the SMTP host, port, sender address, login, and recipient.',
      },
    });
  }
});

export const emailSettingsRoutes = router;
