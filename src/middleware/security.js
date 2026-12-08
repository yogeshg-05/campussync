/**
 * @fileoverview Security middleware providing Helmet CSP headers, API rate limiting,
 * strict payload validation, and XSS input sanitization.
 */

import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { getCampusConfig } from '../data/campusData.js';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Strips HTML tags, null bytes, control characters, and unsafe URI schemes
 * from untrusted string inputs while preserving standard punctuation.
 *
 * @param {unknown} value - Raw input value.
 * @param {number} [maxLength=200] - Maximum allowed character length.
 * @returns {string} Sanitized string.
 */
export function sanitizeString(value, maxLength = 200) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\0/g, '')
    .replace(/[\u0001-\u001F\u007F]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates whether a YYYY-MM-DD string represents a real calendar date.
 * @param {string} dateStr - Date string to validate.
 * @returns {boolean} True if valid calendar date.
 */
function isValidCalendarDate(dateStr) {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === dateStr;
}

/**
 * Creates configured Helmet middleware with strict Content Security Policy.
 * @returns {Function} Express middleware.
 */
export function createHelmetMiddleware() {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"]
      }
    },
    crossOriginEmbedderPolicy: false
  });
}

/**
 * Creates API rate-limiting middleware.
 * @param {Object} [options] - Optional overrides for windowMs and max.
 * @returns {Function} Express middleware.
 */
export function createRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs || 15 * 60 * 1000,
    max: options.max || 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      error: 'Too many requests from this IP. Please try again shortly.'
    }
  });
}

/**
 * Express middleware that strictly validates, normalizes, and sanitizes
 * incoming event proposal payloads (`POST /api/events` & `POST /api/events/analyze`).
 * Rejects malformed or out-of-range fields with HTTP 400 Bad Request.
 *
 * @param {import('express').Request} req - Express request.
 * @param {import('express').Response} res - Express response.
 * @param {import('express').NextFunction} next - Next middleware.
 */
export function validateEventPayload(req, res, next) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({
      error: 'Request body must be a JSON object.'
    });
  }

  const config = getCampusConfig();
  const validVenues = new Set(config.venues.map((v) => v.id));
  const validSlots = new Set(config.timeSlots.map((s) => s.id));
  const validAudiences = new Set(config.audiencePools.map((a) => a.id));
  const validClubs = new Set(config.clubs.map((c) => c.id));
  const validCategories = new Set(config.categories);
  const validEquipment = new Set(config.equipmentList);

  const errors = [];

  const title = sanitizeString(req.body.title, 120);
  if (title.length < 3) {
    errors.push('title must be a string with at least 3 non-HTML characters.');
  }

  const clubId = sanitizeString(req.body.clubId, 50);
  if (!validClubs.has(clubId)) {
    errors.push('clubId must reference a registered campus club.');
  }

  const category = sanitizeString(req.body.category, 40);
  if (!validCategories.has(category)) {
    errors.push('category must be a recognized campus event category.');
  }

  const date = sanitizeString(req.body.date, 10);
  if (!isValidCalendarDate(date)) {
    errors.push('date must be a valid calendar date in YYYY-MM-DD format.');
  }

  const timeSlotId = sanitizeString(req.body.timeSlotId, 20);
  if (!validSlots.has(timeSlotId)) {
    errors.push('timeSlotId must match an official campus scheduling block.');
  }

  const venueId = sanitizeString(req.body.venueId, 50);
  if (!validVenues.has(venueId)) {
    errors.push('venueId must reference a valid campus venue.');
  }

  const audiencePool = sanitizeString(req.body.audiencePool, 40);
  if (!validAudiences.has(audiencePool)) {
    errors.push('audiencePool must reference a valid target audience pool.');
  }

  const expectedAttendance = Number(req.body.expectedAttendance);
  if (!Number.isInteger(expectedAttendance) || expectedAttendance < 1 || expectedAttendance > 5000) {
    errors.push('expectedAttendance must be an integer between 1 and 5000.');
  }

  const estimatedBudget = Number(req.body.estimatedBudget);
  if (!Number.isFinite(estimatedBudget) || estimatedBudget < 0 || estimatedBudget > 500000) {
    errors.push('estimatedBudget must be a finite number between 0 and 500000.');
  }

  let requiredEquipment = [];
  if (req.body.requiredEquipment !== undefined) {
    if (!Array.isArray(req.body.requiredEquipment)) {
      errors.push('requiredEquipment must be an array of equipment identifiers.');
    } else {
      const normalized = [];
      for (const item of req.body.requiredEquipment) {
        const cleanItem = sanitizeString(item, 30);
        if (!validEquipment.has(cleanItem)) {
          errors.push(`Invalid equipment tag: "${cleanItem || String(item)}".`);
        } else if (!normalized.includes(cleanItem)) {
          normalized.push(cleanItem);
        }
      }
      requiredEquipment = normalized;
    }
  }

  const requiresAccessibleVenue =
    req.body.requiresAccessibleVenue === undefined ? true : Boolean(req.body.requiresAccessibleVenue);
  const hasRefreshments = Boolean(req.body.hasRefreshments);
  const notes = sanitizeString(req.body.notes || '', 300);

  if (errors.length > 0) {
    return res.status(400).json({
      error: 'Validation failed',
      details: errors
    });
  }

  req.sanitizedEvent = {
    title,
    clubId,
    category,
    date,
    timeSlotId,
    venueId,
    audiencePool,
    expectedAttendance,
    estimatedBudget: Math.round(estimatedBudget * 100) / 100,
    requiredEquipment,
    requiresAccessibleVenue,
    hasRefreshments,
    notes
  };

  return next();
}
