import crypto from 'node:crypto';
import { db } from './db.mjs';

const TOKEN_SECRET =
  process.env.RMS_SECRET ||
  (process.env.NODE_ENV === 'production' ? '' : crypto.randomBytes(32).toString('hex'));

if (!TOKEN_SECRET) {
  throw new Error('RMS_SECRET must be set in production');
}

export const COOKIE_NAME = 'rms_token';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const key = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (key.length !== derived.length) return false;
  return crypto.timingSafeEqual(key, derived);
}

export function signToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 16, // 16h shift session
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

export function getStaffProfile(staffId) {
  const user = db
    .prepare(
      `SELECT s.id, s.employee_code, s.full_name, s.email, s.phone, s.username,
              s.role, s.department_id, s.shift, s.is_available, s.is_active,
              s.hired_date, d.name AS department_name, d.code AS department_code, d.color AS department_color
       FROM staff s
       LEFT JOIN kitchen_departments d ON d.id = s.department_id
       WHERE s.id = ?`
    )
    .get(staffId);
  if (!user) return null;
  const sections = db
    .prepare(
      `SELECT sec.id, sec.name, sec.code, sec.floor, sec.is_open
       FROM staff_sections ss
       JOIN sections sec ON sec.id = ss.section_id
       WHERE ss.staff_id = ?
       ORDER BY sec.id`
    )
    .all(staffId);
  return {
    ...user,
    is_available: Boolean(user.is_available),
    is_active: Boolean(user.is_active),
    sections,
    section_ids: sections.map((s) => s.id),
  };
}

export function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.query && typeof req.query.token === 'string' && req.path === '/stream') {
    return req.query.token;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[COOKIE_NAME] || null;
}

export function requireAuth(req, res, next) {
  const token = extractToken(req);
  const payload = verifyToken(token);
  if (!payload || !payload.sub) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const profile = getStaffProfile(payload.sub);
  if (!profile || !profile.is_active) {
    return res.status(401).json({ error: 'Account is inactive or not found' });
  }
  req.user = profile;
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${roles.join(' or ')}`,
      });
    }
    next();
  };
}

export function assertSectionAccess(user, sectionId) {
  if (user.role === 'admin' || user.role === 'manager') return true;
  return user.section_ids.includes(Number(sectionId));
}

export function assertDepartmentAccess(user, departmentId) {
  if (user.role === 'admin' || user.role === 'manager') return true;
  return Number(user.department_id) === Number(departmentId);
}
