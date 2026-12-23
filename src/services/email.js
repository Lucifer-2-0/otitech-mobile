import nodemailer from 'nodemailer';
import config from '../config/index.js';
import logger from '../config/logger.js';

let transporter = null;

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

const getTransporter = () => {
  if (!transporter && config.email.host && config.email.user && config.email.pass) {
    transporter = nodemailer.createTransport({
      host: config.email.host,
      port: config.email.port,
      secure: config.email.port === 465,
      requireTLS: config.email.port !== 465,
      tls: { rejectUnauthorized: true },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      auth: {
        user: config.email.user,
        pass: config.email.pass,
      },
    });
  }
  return transporter;
};

export const sendEnquiryNotification = async (enquiry) => {
  const t = getTransporter();
  if (!t) {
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

  await t.sendMail({
    from: config.email.from,
    to: config.email.from,
    subject: `New Enquiry: ${serviceLabels[enquiry.service] || 'Website enquiry'} - ${String(enquiry.name).replace(/[\r\n]/g, ' ').slice(0, 100)}`,
    html,
  });
};

export const sendContactEmail = async (to, subject, html) => {
  const t = getTransporter();
  if (!t) {
    logger.warn('Email transporter not configured');
    return;
  }

  await t.sendMail({
    from: config.email.from,
    to,
    subject,
    html,
  });
};

export const sendVerificationEmail = async ({ email, fullName, token }) => {
  const t = getTransporter();
  if (!t) throw new Error('Email verification delivery is not configured');
  const verificationUrl = new URL('/seller/verify-email.html', config.siteUrl);
  verificationUrl.hash = new URLSearchParams({ token }).toString();
  const safeName = escapeHtml(fullName);
  const safeUrl = escapeHtml(verificationUrl.toString());
  await t.sendMail({
    from: config.email.from,
    to: email,
    subject: 'Verify your OTI-TECH account',
    text: `Hello ${fullName}, verify your OTI-TECH account using this link: ${verificationUrl}`,
    html: `<p>Hello ${safeName},</p><p>Confirm your email address to activate your OTI-TECH account.</p><p><a href="${safeUrl}">Verify email address</a></p><p>This link expires in 24 hours. If you did not request this account, you can ignore this message.</p>`,
  });
};

export default { sendEnquiryNotification, sendContactEmail, sendVerificationEmail };
