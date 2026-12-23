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

const renderEmailTemplate = ({ preheader, content }) => `
  <!doctype html>
  <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>OTI-TECH</title>
    </head>
    <body style="margin:0;padding:0;background:#f6f5fa;color:#28243b;font-family:Arial,Helvetica,sans-serif;">
      <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;background:#f6f5fa;">
        <tr>
          <td align="center" style="padding:32px 14px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;">
              <tr>
                <td style="padding:22px 28px;background:#24104f;border-radius:14px 14px 0 0;">
                  <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                    <tr>
                      <td valign="middle" style="width:38px;height:38px;border-radius:9px;background:#fff;color:#24104f;text-align:center;font-size:15px;font-weight:800;letter-spacing:-.5px;">OT</td>
                      <td valign="middle" style="padding-left:12px;color:#fff;">
                        <div style="font-size:16px;font-weight:700;line-height:1.25;">OTI-TECH</div>
                        <div style="margin-top:3px;color:#d8cfee;font-size:12px;line-height:1.3;">Property &amp; project services</div>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:36px 34px 30px;background:#fff;">${content}</td>
              </tr>
              <tr>
                <td style="padding:22px 28px;color:#77758a;text-align:center;">
                  <p style="margin:0 0 6px;font-size:12px;line-height:1.5;">This is an automated message from OTI-TECH.</p>
                  <p style="margin:0;color:#9895a6;font-size:11px;line-height:1.5;">&copy; OTI-TECH</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
  </html>
`;

const htmlToText = (html) => String(html || '')
  .replace(/<\s*br\s*\/?>/gi, '\n')
  .replace(/<\/(?:p|div|h[1-6]|tr|li)>/gi, '\n')
  .replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;/gi, "'")
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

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

  const safeName = escapeHtml(enquiry.name);
  const safePhone = escapeHtml(enquiry.phone);
  const safeEmail = escapeHtml(enquiry.email || 'Not provided');
  const safeService = escapeHtml(serviceLabels[enquiry.service] || enquiry.service);
  const subjectService = String(serviceLabels[enquiry.service] || enquiry.service || 'Website enquiry')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 80);
  const subjectName = String(enquiry.name || 'Website visitor').replace(/[\r\n]+/g, ' ').slice(0, 100);
  const safeMessage = escapeHtml(enquiry.message).replace(/\r?\n/g, '<br>');
  const receivedAt = new Date(enquiry.createdAt).toLocaleString();
  const safeReceivedAt = escapeHtml(receivedAt);
  const safeId = escapeHtml(enquiry.id);
  const content = `
    <p style="margin:0 0 10px;color:#4b2398;font-size:12px;font-weight:700;letter-spacing:.04em;">WEBSITE ENQUIRY</p>
    <h1 style="margin:0 0 20px;color:#24104f;font-size:27px;line-height:1.25;">New enquiry received</h1>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
      <tr><td style="padding:9px 0;border-bottom:1px solid #eeeaf4;color:#77758a;font-size:13px;">Name</td><td align="right" style="padding:9px 0;border-bottom:1px solid #eeeaf4;color:#28243b;font-size:14px;font-weight:700;">${safeName}</td></tr>
      <tr><td style="padding:9px 0;border-bottom:1px solid #eeeaf4;color:#77758a;font-size:13px;">Phone</td><td align="right" style="padding:9px 0;border-bottom:1px solid #eeeaf4;color:#28243b;font-size:14px;font-weight:700;">${safePhone}</td></tr>
      <tr><td style="padding:9px 0;border-bottom:1px solid #eeeaf4;color:#77758a;font-size:13px;">Email</td><td align="right" style="padding:9px 0;border-bottom:1px solid #eeeaf4;color:#28243b;font-size:14px;font-weight:700;">${safeEmail}</td></tr>
      <tr><td style="padding:9px 0;border-bottom:1px solid #eeeaf4;color:#77758a;font-size:13px;">Service</td><td align="right" style="padding:9px 0;border-bottom:1px solid #eeeaf4;color:#28243b;font-size:14px;font-weight:700;">${safeService}</td></tr>
    </table>
    <div style="margin:22px 0 18px;padding:16px 18px;border:1px solid #e7e4ef;border-radius:9px;background:#fbfaff;">
      <p style="margin:0 0 8px;color:#77758a;font-size:12px;font-weight:700;letter-spacing:.04em;">MESSAGE</p>
      <p style="margin:0;color:#3d3950;font-size:15px;line-height:1.7;">${safeMessage}</p>
    </div>
    <p style="margin:0;color:#9895a6;font-size:11px;line-height:1.5;">Enquiry ${safeId} · Received ${safeReceivedAt}</p>
  `;
  const html = renderEmailTemplate({ preheader: `New enquiry from ${enquiry.name}`, content });
  const text = [
    'New enquiry received',
    '',
    `Name: ${String(enquiry.name)}`,
    `Phone: ${String(enquiry.phone)}`,
    `Email: ${String(enquiry.email || 'Not provided')}`,
    `Service: ${serviceLabels[enquiry.service] || enquiry.service}`,
    '',
    'Message:',
    String(enquiry.message),
    '',
    `Enquiry ID: ${enquiry.id} | Received: ${receivedAt}`,
  ].join('\n');

  await transport.sendMail({
    from: sender(settings),
    to: settings.fromAddress,
    subject: `New Enquiry: ${subjectService} - ${subjectName}`,
    text,
    html,
  });
};

export const sendContactEmail = async (to, subject, html, text) => {
  const { transport, settings } = await getTransporter();
  if (!transport) {
    logger.warn('Email transporter not configured');
    return;
  }

  const content = String(html || '<p style="margin:0;color:#5d596b;font-size:15px;line-height:1.7;">There is no message content to display.</p>');
  await transport.sendMail({
    from: sender(settings),
    to,
    subject: String(subject || 'Message from OTI-TECH').replace(/[\r\n]+/g, ' ').slice(0, 180),
    text: String(text || htmlToText(content)),
    html: renderEmailTemplate({ preheader: subject || 'Message from OTI-TECH', content }),
  });
};

export const sendListingStatusEmail = async ({ email, fullName, listingTitle, status }) => {
  const { transport, settings } = await getTransporter();
  if (!transport) throw new Error('Listing email delivery is not configured');

  const messages = {
    pending: {
      label: 'Pending review',
      subject: 'Your listing is awaiting review',
      heading: 'Your listing is in review',
      detail: 'Your listing is pending review. Our team will review it and email you when its status changes.',
      color: '#4b2398',
    },
    approved: {
      label: 'Approved and published',
      subject: 'Your listing is approved',
      heading: 'Your listing is now live',
      detail: 'Your listing has been approved and published on OTI-TECH.',
      color: '#18744b',
    },
    rejected: {
      label: 'Not approved',
      subject: 'Your listing needs an update',
      heading: 'Your listing was not approved',
      detail: 'Please review the listing in your seller dashboard and update its details before submitting it again.',
      color: '#b42334',
    },
  };
  const message = messages[status];
  if (!message) throw new Error('Unsupported listing email status');

  const safeNameText = String(fullName || 'there').replace(/[\r\n]+/g, ' ').trim() || 'there';
  const safeName = escapeHtml(safeNameText);
  const safeTitle = escapeHtml(String(listingTitle || 'Your property listing').replace(/[\r\n]+/g, ' ').trim());
  const dashboardUrl = new URL('/seller/dashboard.html', config.siteUrl);
  const safeDashboardUrl = escapeHtml(dashboardUrl.toString());
  const text = [
    `Hello ${safeNameText},`,
    '',
    `Status: ${message.label}`,
    `Listing: ${String(listingTitle || 'Your property listing').replace(/[\r\n]+/g, ' ').trim()}`,
    '',
    message.detail,
    '',
    `Open your seller dashboard: ${dashboardUrl.toString()}`,
    '',
    'This is an automated OTI-TECH listing update.',
  ].join('\n');
  const html = `
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${escapeHtml(message.subject)} | OTI-TECH</title>
      </head>
      <body style="margin:0;padding:0;background:#f6f5fa;color:#28243b;font-family:Arial,Helvetica,sans-serif;">
        <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(message.label)}: ${safeTitle}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;background:#f6f5fa;">
          <tr>
            <td align="center" style="padding:32px 14px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;">
                <tr>
                  <td style="padding:22px 28px;background:#24104f;border-radius:14px 14px 0 0;">
                    <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                      <tr>
                        <td valign="middle" style="width:38px;height:38px;border-radius:9px;background:#fff;color:#24104f;text-align:center;font-size:15px;font-weight:800;letter-spacing:-.5px;">OT</td>
                        <td valign="middle" style="padding-left:12px;color:#fff;">
                          <div style="font-size:16px;font-weight:700;line-height:1.25;">OTI-TECH</div>
                          <div style="margin-top:3px;color:#d8cfee;font-size:12px;line-height:1.3;">Property &amp; project services</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:36px 34px 30px;background:#fff;">
                    <p style="margin:0 0 14px;"><span style="display:inline-block;padding:6px 10px;border-radius:999px;background:${message.color};color:#fff;font-size:12px;font-weight:700;line-height:1.2;">${escapeHtml(message.label)}</span></p>
                    <h1 style="margin:0 0 18px;color:#24104f;font-size:27px;line-height:1.25;font-weight:700;">${escapeHtml(message.heading)}</h1>
                    <p style="margin:0 0 14px;color:#3d3950;font-size:16px;line-height:1.65;">Hello ${safeName},</p>
                    <p style="margin:0 0 20px;color:#5d596b;font-size:15px;line-height:1.7;">${escapeHtml(message.detail)}</p>
                    <div style="margin:0 0 24px;padding:16px 18px;border:1px solid #e7e4ef;border-radius:9px;background:#fbfaff;">
                      <p style="margin:0 0 5px;color:#77758a;font-size:12px;line-height:1.4;">LISTING</p>
                      <p style="margin:0;color:#24104f;font-size:16px;font-weight:700;line-height:1.5;">${safeTitle}</p>
                    </div>
                    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 8px;border-collapse:collapse;">
                      <tr>
                        <td align="center" bgcolor="#4b2398" style="border-radius:8px;">
                          <a href="${safeDashboardUrl}" style="display:inline-block;padding:15px 24px;border:1px solid #4b2398;border-radius:8px;background:#4b2398;color:#fff;font-size:15px;font-weight:700;line-height:1.2;text-align:center;text-decoration:none;">Open seller dashboard</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:22px 28px;color:#77758a;text-align:center;">
                    <p style="margin:0 0 6px;font-size:12px;line-height:1.5;">This is an automated OTI-TECH listing update.</p>
                    <p style="margin:0;color:#9895a6;font-size:11px;line-height:1.5;">&copy; OTI-TECH</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;

  await transport.sendMail({
    from: sender(settings),
    to: email,
    subject: `${message.subject}: ${String(listingTitle || 'Property listing').replace(/[\r\n]+/g, ' ').slice(0, 120)}`,
    text,
    html,
  });
};

export const sendVerificationEmail = async ({ email, fullName, token }) => {
  const { transport, settings } = await getTransporter();
  if (!transport) throw new Error('Email verification delivery is not configured');
  const verificationUrl = new URL('/seller/verify-email.html', config.siteUrl);
  verificationUrl.hash = new URLSearchParams({ token }).toString();
  const displayName = String(fullName || 'there').replace(/[\r\n]+/g, ' ').trim() || 'there';
  const safeName = escapeHtml(displayName);
  const safeUrl = escapeHtml(verificationUrl.toString());
  const text = [
    `Hello ${displayName},`,
    '',
    'Thanks for creating an OTI-TECH account. Confirm your email address to activate your account and continue to your seller dashboard.',
    '',
    `Confirm your email: ${verificationUrl.toString()}`,
    '',
    'This link expires in 24 hours.',
    'If you did not request this account, you can ignore this message.',
  ].join('\n');
  const html = `
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Confirm your OTI-TECH email</title>
      </head>
      <body style="margin:0;padding:0;background:#f6f5fa;color:#28243b;font-family:Arial,Helvetica,sans-serif;">
        <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
          Confirm your OTI-TECH email address to activate your account.
        </div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;background:#f6f5fa;">
          <tr>
            <td align="center" style="padding:32px 14px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;">
                <tr>
                  <td style="padding:22px 28px;background:#24104f;border-radius:14px 14px 0 0;">
                    <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                      <tr>
                        <td valign="middle" style="width:38px;height:38px;border-radius:9px;background:#fff;color:#24104f;text-align:center;font-size:15px;font-weight:800;letter-spacing:-.5px;">OT</td>
                        <td valign="middle" style="padding-left:12px;color:#fff;">
                          <div style="font-size:16px;font-weight:700;line-height:1.25;">OTI-TECH</div>
                          <div style="margin-top:3px;color:#d8cfee;font-size:12px;line-height:1.3;">Property &amp; project services</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:38px 34px 30px;background:#fff;">
                    <p style="margin:0 0 12px;color:#4b2398;font-size:12px;font-weight:700;letter-spacing:.04em;">ACCOUNT VERIFICATION</p>
                    <h1 style="margin:0 0 18px;color:#24104f;font-size:28px;line-height:1.2;font-weight:700;">Confirm your email</h1>
                    <p style="margin:0 0 14px;color:#3d3950;font-size:16px;line-height:1.65;">Hello ${safeName},</p>
                    <p style="margin:0 0 26px;color:#5d596b;font-size:15px;line-height:1.7;">Thanks for creating an OTI-TECH account. Confirm your email address to activate your account and continue to your seller dashboard.</p>
                    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 26px;border-collapse:collapse;">
                      <tr>
                        <td align="center" bgcolor="#4b2398" style="border-radius:8px;">
                          <a href="${safeUrl}" style="display:inline-block;padding:15px 24px;border:1px solid #4b2398;border-radius:8px;background:#4b2398;color:#fff;font-size:15px;font-weight:700;line-height:1.2;text-align:center;text-decoration:none;">Confirm email address</a>
                        </td>
                      </tr>
                    </table>
                    <p style="margin:0;color:#77758a;font-size:13px;line-height:1.6;">This confirmation link expires in 24 hours.</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:24px 34px;background:#fbfaff;border-top:1px solid #e7e4ef;">
                    <p style="margin:0 0 8px;color:#4f4671;font-size:13px;font-weight:700;line-height:1.4;">Button not working?</p>
                    <p style="margin:0 0 8px;color:#77758a;font-size:13px;line-height:1.6;">Copy this link and open it in your browser:</p>
                    <p style="margin:0;overflow-wrap:anywhere;word-break:break-word;font-size:12px;line-height:1.6;"><a href="${safeUrl}" style="color:#4b2398;text-decoration:underline;">${safeUrl}</a></p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:22px 28px;color:#77758a;text-align:center;">
                    <p style="margin:0 0 6px;font-size:12px;line-height:1.5;">If you did not request this account, you can ignore this message.</p>
                    <p style="margin:0;color:#9895a6;font-size:11px;line-height:1.5;">&copy; OTI-TECH. This is an automated account message.</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `;
  await transport.sendMail({
    from: sender(settings),
    to: email,
    subject: 'Confirm your OTI-TECH email address',
    text,
    html,
  });
};

export const sendTestEmail = async (recipient) => {
  const { transport, settings } = await getTransporter();
  if (!transport) throw new Error('SMTP is not configured. Save your email settings first.');
  const safeRecipient = escapeHtml(recipient);
  const content = `
    <p style="margin:0 0 10px;color:#4b2398;font-size:12px;font-weight:700;letter-spacing:.04em;">EMAIL SETTINGS</p>
    <h1 style="margin:0 0 18px;color:#24104f;font-size:27px;line-height:1.25;">Email settings are working</h1>
    <p style="margin:0 0 20px;color:#5d596b;font-size:15px;line-height:1.7;">Your OTI-TECH email settings are working. This confirms the saved SMTP settings can submit email.</p>
    <div style="padding:16px 18px;border:1px solid #e7e4ef;border-radius:9px;background:#fbfaff;">
      <p style="margin:0 0 6px;color:#77758a;font-size:12px;line-height:1.4;">TEST RECIPIENT</p>
      <p style="margin:0;color:#24104f;font-size:15px;font-weight:700;line-height:1.5;">${safeRecipient}</p>
    </div>
    <p style="margin:18px 0 0;color:#77758a;font-size:13px;line-height:1.6;">You received this message because an administrator sent a test from the OTI-TECH email settings.</p>
  `;
  await transport.sendMail({
    from: sender(settings),
    to: recipient,
    subject: 'OTI-TECH email settings test',
    text: [
      'Your OTI-TECH email settings are working.',
      'This confirms the saved SMTP settings can submit email.',
      '',
      `Test recipient: ${String(recipient)}`,
      'You received this message because an administrator sent a test from the OTI-TECH email settings.',
    ].join('\n'),
    html: renderEmailTemplate({
      preheader: 'Your OTI-TECH email settings are working.',
      content,
    }),
  });
};

export default { sendEnquiryNotification, sendContactEmail, sendListingStatusEmail, sendVerificationEmail, sendTestEmail };
