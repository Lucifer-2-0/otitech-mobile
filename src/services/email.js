import { createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import config from '../config/index.js';
import logger from '../config/logger.js';
import { getEmailSettingsForDelivery } from './email-settings.js';

let transporter = null;
let transporterFingerprint = '';

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

const sender = (settings) => ({ name: settings.fromName, address: settings.fromAddress });

const getTransporter = async () => {
  const settings = await getEmailSettingsForDelivery();
  if (!settings.host) return { transport: null, settings };
  if (Boolean(settings.username) !== Boolean(settings.password)) {
    throw new Error('SMTP username and password must both be provided, or both be blank.');
  }

  const fingerprint = createHash('sha256').update(JSON.stringify({
    host: settings.host,
    port: settings.port,
    encryption: settings.encryption,
    username: settings.username,
    password: settings.password,
  })).digest('hex');

  if (transporter && transporterFingerprint === fingerprint) return { transport: transporter, settings };
  if (transporter) transporter.close();

  transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.encryption === 'smtps',
    requireTLS: settings.encryption === 'starttls',
    tls: { rejectUnauthorized: true },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    ...(settings.username ? { auth: { user: settings.username, pass: settings.password } } : {}),
  });
  transporterFingerprint = fingerprint;
  return { transport: transporter, settings };
};

export const sendEnquiryNotification = async (enquiry) => {
  const { transport, settings } = await getTransporter();
  if (!transport) {
    logger.warn('Email transporter not configured, skipping notification');
    return;
  }

  const serviceLabels = {
    building_design: 'Building Design',
    construction: 'Building Construction',
    real_estate: 'Real Estate',
    project_support: 'Project Support',
  };

  const html = `
    <h2>New Enquiry Received</h2>
    <p><strong>Name:</strong> ${escapeHtml(enquiry.name)}</p>
    <p><strong>Phone:</strong> ${escapeHtml(enquiry.phone)}</p>
    <p><strong>Email:</strong> ${escapeHtml(enquiry.email || 'Not provided')}</p>
    <p><strong>Service:</strong> ${escapeHtml(serviceLabels[enquiry.service] || enquiry.service)}</p>
    <p><strong>Message:</strong></p>
    <p>${escapeHtml(enquiry.message).replace(/\r?\n/g, '<br>')}</p>
    <hr>
    <p><small>Enquiry ID: ${enquiry.id} | Received: ${new Date(enquiry.createdAt).toLocaleString()}</small></p>
  `;

  await transport.sendMail({
    from: sender(settings),
    to: settings.fromAddress,
    subject: `New Enquiry: ${serviceLabels[enquiry.service] || 'Website enquiry'} - ${String(enquiry.name).replace(/[\r\n]/g, ' ').slice(0, 100)}`,
    html,
  });
};

export const sendContactEmail = async (to, subject, html) => {
  const { transport, settings } = await getTransporter();
  if (!transport) {
    logger.warn('Email transporter not configured');
    return;
  }

  await transport.sendMail({ from: sender(settings), to, subject, html });
};

export const sendVerificationEmail = async ({ email, fullName, token }) => {
  const { transport, settings } = await getTransporter();
  if (!transport) throw new Error('Email verification delivery is not configured');
  const verificationUrl = new URL('/seller/verify-email.html', config.siteUrl);
  verificationUrl.hash = new URLSearchParams({ token }).toString();
  const safeName = escapeHtml(fullName);
  const safeUrl = escapeHtml(verificationUrl.toString());
  await transport.sendMail({
    from: sender(settings),
    to: email,
    subject: 'Verify your OTI-TECH account',
    text: `Hello ${fullName}, verify your OTI-TECH account using this link: ${verificationUrl}`,
    html: `<p>Hello ${safeName},</p><p>Confirm your email address to activate your OTI-TECH account.</p><p><a href="${safeUrl}">Verify email address</a></p><p>This link expires in 24 hours. If you did not request this account, you can ignore this message.</p>`,
  });
};

export const sendTestEmail = async (recipient) => {
  const { transport, settings } = await getTransporter();
  if (!transport) throw new Error('SMTP is not configured. Save your email settings first.');
  const safeRecipient = escapeHtml(recipient);
  const html = `<p>Your OTI-TECH email settings are working.</p><p>This confirms the saved SMTP settings can submit email.</p><p>Test recipient: ${safeRecipient}</p>`;
  await transport.sendMail({
    from: sender(settings),
    to: recipient,
    subject: 'OTI-TECH email settings test',
    text: 'Your OTI-TECH email settings are working. This confirms the saved SMTP settings can submit email.',
    html,
  });
};

export default { sendEnquiryNotification, sendContactEmail, sendVerificationEmail, sendTestEmail };
