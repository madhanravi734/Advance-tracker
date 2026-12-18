import crypto from 'node:crypto';
import type { Collection } from 'mongodb';
import nodemailer from 'nodemailer';
import type { ApiRequest, ApiResponse } from '../lib/httpTypes.js';
import {
  hashPassword,
  MAX_STAFF_USERS,
  requireAuth,
  signAuthToken,
  verifyPassword,
  type UserDoc
} from '../lib/auth.js';
import { getDatabase, isMongoConfigured } from '../lib/mongodb.js';

interface PasswordResetDoc {
  email: string;
  codeHash: string;
  expiresAt: string;
  attempts: number;
  createdAt: string;
}

function cleanEmail(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.trim().toLowerCase().slice(0, 120);
}

function cleanDisplayUsername(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.trim().replace(/\s+/g, ' ').slice(0, 60);
}

function normalizeUsername(val: unknown): string {
  return cleanDisplayUsername(val).toLowerCase();
}

function cleanPassword(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, 128);
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const head = local.slice(0, 2);
  return `${head}${'*'.repeat(Math.max(2, local.length - 2))}@${domain}`;
}

function hashOtp(email: string, code: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.createHash('sha256').update(`${salt}:${email}:${code}`).digest('hex');
  return `${salt}:${digest}`;
}

function verifyOtp(email: string, code: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const candidateHex = crypto
    .createHash('sha256')
    .update(`${salt}:${email}:${code.trim()}`)
    .digest('hex');
  const a = Buffer.from(candidateHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isEmailTransportConfigured(): boolean {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
  return hasResend || hasSmtp;
}

async function sendAdminVerificationEmail(
  toEmail: string,
  adminUsername: string,
  code: string
): Promise<void> {
  const subject = 'Advance Tracker — 2-Step Verification Code';
  const textBody = [
    `Hello ${adminUsername},`,
    '',
    `Your 2-step verification code to reset your Advance Tracker Admin password is: ${code}`,
    '',
    'This code expires in 10 minutes. If you did not request this, ignore this email.'
  ].join('\n');

  const htmlBody = `
    <div style="font-family: Tahoma, Arial, sans-serif; color: #111; max-width: 480px; border: 2px solid #0a246a; padding: 16px;">
      <div style="background: #0a246a; color: #fff; font-weight: bold; padding: 8px 12px; margin: -16px -16px 14px -16px;">
        Advance Tracker — 2-Step Security Verification
      </div>
      <p style="margin: 0 0 10px 0;">Hello <strong>${adminUsername}</strong>,</p>
      <p style="margin: 0 0 12px 0;">Use this 6-digit verification code to reset your Admin password:</p>
      <div style="font-size: 26px; font-weight: bold; letter-spacing: 6px; color: #0a246a; background: #ffffe1; border: 1px solid #808080; padding: 10px 16px; text-align: center;">
        ${code}
      </div>
      <p style="margin: 12px 0 0 0; font-size: 12px; color: #555;">
        Valid for 10 minutes. If you did not request a password reset, you can safely ignore this message.
      </p>
    </div>
  `;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const fromAddr = process.env.RESEND_FROM?.trim() || 'Advance Tracker <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromAddr,
        to: [toEmail],
        subject,
        text: textBody,
        html: htmlBody
      })
    });
    if (!res.ok) {
      const errText = await res.text();
      let detail = errText;
      try {
        const parsed = JSON.parse(errText) as { message?: string };
        if (parsed.message) detail = parsed.message;
      } catch {
        // Use raw text
      }
      throw new Error(`Email service error (Resend): ${detail}`);
    }
    return;
  }

  const smtpUser = process.env.SMTP_USER?.trim() || '';
  const smtpPass = process.env.SMTP_PASS?.trim() || '';
  const smtpHost =
    process.env.SMTP_HOST?.trim() ||
    (smtpUser.toLowerCase().endsWith('@gmail.com') ? 'smtp.gmail.com' : '');
  const smtpPort = Number(process.env.SMTP_PORT || '465') || 465;
  const smtpSecure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : smtpPort === 465;
  const fromAddr = process.env.SMTP_FROM?.trim() || `"Advance Tracker" <${smtpUser}>`;

  if (!smtpHost || !smtpUser || !smtpPass) {
    throw new Error(
      'Email verification is not configured on the server. Add SMTP_USER & SMTP_PASS (or RESEND_API_KEY) in Vercel Environment Variables.'
    );
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    auth: {
      user: smtpUser,
      pass: smtpPass
    }
  });

  await transporter.sendMail({
    from: fromAddr,
    to: toEmail,
    subject,
    text: textBody,
    html: htmlBody
  });
}

async function findUserByIdentifier(
  usersCol: Collection<UserDoc>,
  identifier: string,
  roleFilter?: 'admin' | 'staff'
): Promise<UserDoc | null> {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return null;
  const query: Record<string, unknown> = {
    $or: [{ email: { $eq: normalized } }, { username: { $eq: normalized } }]
  };
  if (roleFilter) {
    query.role = roleFilter;
  }
  return usersCol.findOne(query);
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!isMongoConfigured()) {
    return res.status(503).json({
      configured: false,
      error: 'MONGODB_URI not configured',
      fallback: true
    });
  }

  try {
    const db = await getDatabase();
    const usersCol = db.collection<UserDoc>('users');
    const resetsCol = db.collection<PasswordResetDoc>('password_resets');

    const envAdminEmail = cleanEmail(process.env.ADMIN_EMAIL);
    const envAdminUsername = normalizeUsername(process.env.ADMIN_USERNAME) || 'admin';
    const envAdminPass = cleanPassword(process.env.ADMIN_PASSWORD);
    const hasEnvAdmin = Boolean(envAdminEmail && envAdminPass);

    if (req.method === 'GET') {
      const action = typeof req.query.action === 'string' ? req.query.action : 'status';

      if (action === 'users') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const docs = await usersCol
          .find({}, { projection: { _id: 0, passwordHash: 0 } })
          .sort({ createdAt: 1 })
          .toArray();
        return res.status(200).json({ users: docs, maxStaffUsers: MAX_STAFF_USERS });
      }

      const [adminCount, staffCount] = await Promise.all([
        usersCol.countDocuments({ role: 'admin' }),
        usersCol.countDocuments({ role: 'staff' })
      ]);

      return res.status(200).json({
        configured: true,
        needsSetup: adminCount === 0 && !hasEnvAdmin,
        staffCount,
        maxStaffUsers: MAX_STAFF_USERS,
        emailConfigured: isEmailTransportConfigured()
      });
    }

    if (req.method === 'POST') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const action = typeof body.action === 'string' ? body.action : '';

      if (action === 'setup') {
        const existingAdmins = await usersCol.countDocuments({ role: 'admin' });
        if (existingAdmins > 0 || hasEnvAdmin) {
          return res.status(403).json({
            error: 'Admin setup is already completed. Please sign in.'
          });
        }

        const displayUsername = cleanDisplayUsername(body.username || body.name);
        const username = normalizeUsername(displayUsername);
        const email = cleanEmail(body.email);
        const password = cleanPassword(body.password);

        if (!username || username.length < 2) {
          return res.status(400).json({ error: 'Please enter an Admin Username (min 2 characters).' });
        }
        if (!email || !email.includes('@')) {
          return res.status(400).json({ error: 'Please enter a valid Admin Email address.' });
        }
        if (password.length < 6) {
          return res.status(400).json({ error: 'Password must be at least 6 characters.' });
        }

        const newAdmin: UserDoc = {
          email,
          username,
          name: displayUsername,
          role: 'admin',
          passwordHash: hashPassword(password),
          createdAt: new Date().toISOString()
        };
        await usersCol.insertOne(newAdmin);

        const token = await signAuthToken({
          email: newAdmin.email,
          username: newAdmin.username,
          name: newAdmin.name,
          role: newAdmin.role
        });
        return res.status(201).json({
          token,
          user: {
            email: newAdmin.email,
            username: newAdmin.username,
            name: newAdmin.name,
            role: newAdmin.role,
            createdAt: newAdmin.createdAt
          }
        });
      }

      if (action === 'login') {
        const identifier = String(body.identifier ?? body.email ?? '').trim().toLowerCase();
        const password = cleanPassword(body.password);
        const expectedRole =
          body.expectedRole === 'admin' || body.expectedRole === 'staff'
            ? body.expectedRole
            : null;
        if (!identifier || !password) {
          return res.status(400).json({ error: 'Username/Email and password are required.' });
        }

        if (
          hasEnvAdmin &&
          (identifier === envAdminEmail || identifier === envAdminUsername) &&
          password === envAdminPass
        ) {
          if (expectedRole && expectedRole !== 'admin') {
            return res.status(403).json({
              error: "This is an Admin account. Switch to 'Admin Login'."
            });
          }
          const token = await signAuthToken({
            email: envAdminEmail,
            username: envAdminUsername,
            name: process.env.ADMIN_USERNAME?.trim() || 'Admin',
            role: 'admin'
          });
          return res.status(200).json({
            token,
            user: {
              email: envAdminEmail,
              username: envAdminUsername,
              name: process.env.ADMIN_USERNAME?.trim() || 'Admin',
              role: 'admin'
            }
          });
        }

        const user = await findUserByIdentifier(usersCol, identifier);
        if (!user || !verifyPassword(password, user.passwordHash)) {
          return res.status(401).json({ error: 'Invalid username/email or password.' });
        }

        if (expectedRole && user.role !== expectedRole) {
          return res.status(403).json({
            error:
              user.role === 'admin'
                ? "This is an Admin account. Please select 'Admin Login'."
                : "This is a Staff User account. Please select 'User (Staff)'."
          });
        }

        const username = user.username || user.name.toLowerCase();
        const token = await signAuthToken({
          email: user.email,
          username,
          name: user.name,
          role: user.role
        });
        return res.status(200).json({
          token,
          user: {
            email: user.email,
            username,
            name: user.name,
            role: user.role,
            createdAt: user.createdAt
          }
        });
      }

      if (action === 'send_reset_code') {
        if (!isEmailTransportConfigured()) {
          return res.status(503).json({
            error:
              '2-Step Email is not configured yet. Add SMTP_USER & SMTP_PASS (Gmail App Password) or RESEND_API_KEY in Vercel Environment Variables.'
          });
        }

        const adminDoc = await usersCol.findOne({ role: 'admin' });
        if (!adminDoc) {
          return res.status(404).json({
            error: 'No Admin account found in database. Complete First-Time Admin Setup first.'
          });
        }

        const code = String(crypto.randomInt(100000, 999999));
        const now = Date.now();
        await resetsCol.deleteMany({ email: { $eq: adminDoc.email } });
        await resetsCol.insertOne({
          email: adminDoc.email,
          codeHash: hashOtp(adminDoc.email, code),
          expiresAt: new Date(now + 10 * 60 * 1000).toISOString(),
          attempts: 0,
          createdAt: new Date(now).toISOString()
        });

        await sendAdminVerificationEmail(adminDoc.email, adminDoc.name || adminDoc.username, code);

        return res.status(200).json({
          ok: true,
          maskedEmail: maskEmail(adminDoc.email)
        });
      }

      if (action === 'verify_reset_code') {
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        const newPassword = cleanPassword(body.newPassword);

        if (!code) {
          return res.status(400).json({ error: '6-digit verification code is required.' });
        }
        if (newPassword.length < 6) {
          return res.status(400).json({ error: 'New password must be at least 6 characters.' });
        }

        const adminDoc = await usersCol.findOne({ role: 'admin' });
        if (!adminDoc) {
          return res.status(404).json({ error: 'Admin account not found.' });
        }

        const resetDoc = await resetsCol.findOne({ email: { $eq: adminDoc.email } });
        if (!resetDoc) {
          return res.status(400).json({ error: 'No active verification code. Request a new code.' });
        }
        if (Date.parse(resetDoc.expiresAt) < Date.now()) {
          await resetsCol.deleteMany({ email: { $eq: adminDoc.email } });
          return res.status(400).json({ error: 'Verification code expired. Request a new code.' });
        }
        if (resetDoc.attempts >= 5) {
          await resetsCol.deleteMany({ email: { $eq: adminDoc.email } });
          return res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
        }

        if (!verifyOtp(adminDoc.email, code, resetDoc.codeHash)) {
          await resetsCol.updateOne(
            { email: { $eq: adminDoc.email } },
            { $inc: { attempts: 1 } }
          );
          return res.status(401).json({ error: 'Incorrect verification code. Please check your email.' });
        }

        await Promise.all([
          usersCol.updateOne(
            { email: { $eq: adminDoc.email }, role: 'admin' },
            { $set: { passwordHash: hashPassword(newPassword) } }
          ),
          resetsCol.deleteMany({ email: { $eq: adminDoc.email } })
        ]);

        const username = adminDoc.username || adminDoc.name.toLowerCase();
        const token = await signAuthToken({
          email: adminDoc.email,
          username,
          name: adminDoc.name,
          role: 'admin'
        });

        return res.status(200).json({
          token,
          user: {
            email: adminDoc.email,
            username,
            name: adminDoc.name,
            role: 'admin',
            createdAt: adminDoc.createdAt
          }
        });
      }

      if (action === 'create_user') {
        let isAuthorizedAdmin = false;

        if (req.headers.authorization?.startsWith('Bearer ')) {
          const authUser = await requireAuth(req, res);
          if (!authUser) return;
          if (authUser.role !== 'admin') {
            return res.status(403).json({ error: 'Only Admin can create Staff Users under him.' });
          }
          isAuthorizedAdmin = true;
        } else {
          const adminIdentifier = String(body.adminIdentifier ?? body.adminEmail ?? '')
            .trim()
            .toLowerCase();
          const adminPassword = cleanPassword(body.adminPassword);
          if (!adminIdentifier || !adminPassword) {
            return res.status(401).json({
              error: 'Admin Username/Email and Admin Password are required to create a User.'
            });
          }
          if (
            hasEnvAdmin &&
            (adminIdentifier === envAdminEmail || adminIdentifier === envAdminUsername) &&
            adminPassword === envAdminPass
          ) {
            isAuthorizedAdmin = true;
          } else {
            const adminDoc = await findUserByIdentifier(usersCol, adminIdentifier, 'admin');
            if (adminDoc && verifyPassword(adminPassword, adminDoc.passwordHash)) {
              isAuthorizedAdmin = true;
            }
          }
          if (!isAuthorizedAdmin) {
            return res.status(403).json({
              error: 'Invalid Admin Username/Email or Password. Only Admin can create Staff Users.'
            });
          }
        }

        const staffCount = await usersCol.countDocuments({ role: 'staff' });
        if (staffCount >= MAX_STAFF_USERS) {
          return res.status(400).json({
            error: `Maximum of ${MAX_STAFF_USERS} separate users under Admin reached. Remove a user first to replace them.`
          });
        }

        const displayUsername = cleanDisplayUsername(body.username || body.name);
        const username = normalizeUsername(displayUsername);
        const email = cleanEmail(body.email);
        const password = cleanPassword(body.password);

        if (!username || username.length < 2) {
          return res.status(400).json({ error: 'Please enter a Username (min 2 characters).' });
        }
        if (!email || !email.includes('@')) {
          return res.status(400).json({ error: 'Please enter a valid email address.' });
        }
        if (password.length < 6) {
          return res.status(400).json({ error: 'Password must be at least 6 characters.' });
        }

        const dup = await usersCol.findOne({
          $or: [{ email: { $eq: email } }, { username: { $eq: username } }]
        });
        if (dup) {
          return res.status(409).json({ error: 'A user with this Username or Email already exists.' });
        }

        const newUser: UserDoc = {
          email,
          username,
          name: displayUsername,
          role: 'staff',
          passwordHash: hashPassword(password),
          createdAt: new Date().toISOString()
        };
        await usersCol.insertOne(newUser);

        return res.status(201).json({
          user: {
            email: newUser.email,
            username: newUser.username,
            name: newUser.name,
            role: newUser.role,
            createdAt: newUser.createdAt
          }
        });
      }

      return res.status(400).json({ error: 'Invalid auth action.' });
    }

    if (req.method === 'DELETE') {
      const authUser = await requireAuth(req, res);
      if (!authUser) return;
      if (authUser.role !== 'admin') {
        return res.status(403).json({ error: 'Only Admin can remove users.' });
      }

      const email = cleanEmail(req.query.email);
      if (!email) {
        return res.status(400).json({ error: 'Email is required.' });
      }
      if (email === authUser.email) {
        return res.status(400).json({ error: 'You cannot delete your own active admin account.' });
      }

      await usersCol.deleteOne({ email: { $eq: email }, role: 'staff' });
      return res.status(200).json({ ok: true, email });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Auth service error'
    });
  }
}
