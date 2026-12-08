/**
 * @fileoverview Express REST API router for CampusSync event scheduling,
 * CSP conflict analysis, slot recommendations, CSV export, and state reset.
 */

import { Router } from 'express';
import crypto from 'node:crypto';
import { getCampusConfig, createSeedEvents } from '../data/campusData.js';
import {
  evaluateEvent,
  predictAttendance,
  recommendSlots,
  generateApprovalWorkflow,
  computeCampusAnalytics,
  formatInr
} from '../engine/scheduler.js';
import { sanitizeString, validateEventPayload } from '../middleware/security.js';

/**
 * Escapes a single CSV field and neutralizes spreadsheet formula injection.
 * @param {unknown} value - Cell value.
 * @returns {string} RFC-4180 safe CSV cell string.
 */
function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Creates an isolated CampusSync API router backed by an in-memory event store.
 * @returns {import('express').Router} Configured Express router.
 */
export function createEventsRouter() {
  const router = Router();
  const campusConfig = getCampusConfig();
  let events = createSeedEvents();

  /**
   * GET /api/health — Cloud Run liveness & readiness probe.
   */
  router.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'campussync',
      version: '1.0.0',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  });

  /**
   * GET /api/metadata — Static campus venues, slots, clubs, blackouts, and policies.
   */
  router.get('/metadata', (_req, res) => {
    res.status(200).json(campusConfig);
  });

  /**
   * GET /api/events — Lists scheduled events (with optional filters) and live analytics.
   */
  router.get('/events', (req, res) => {
    const dateFilter = sanitizeString(req.query.date, 10);
    const venueFilter = sanitizeString(req.query.venueId, 50);
    const clubFilter = sanitizeString(req.query.clubId, 50);
    const categoryFilter = sanitizeString(req.query.category, 40);

    const filtered = events.filter((evt) => {
      if (dateFilter && evt.date !== dateFilter) return false;
      if (venueFilter && evt.venueId !== venueFilter) return false;
      if (clubFilter && evt.clubId !== clubFilter) return false;
      if (categoryFilter && evt.category !== categoryFilter) return false;
      return true;
    });

    const analytics = computeCampusAnalytics(events, campusConfig);

    res.status(200).json({
      events: filtered,
      totalCount: events.length,
      filteredCount: filtered.length,
      analytics
    });
  });

  /**
   * GET /api/events/export — Exports current schedule as an RFC-4180 CSV file.
   */
  router.get('/events/export', (_req, res) => {
    const venueNameById = new Map(campusConfig.venues.map((v) => [v.id, v.name]));
    const clubNameById = new Map(campusConfig.clubs.map((c) => [c.id, c.name]));

    const headers = [
      'Event ID',
      'Title',
      'Club',
      'Category',
      'Date',
      'Time Slot',
      'Venue',
      'Audience Pool',
      'Expected Attendance',
      'Estimated Budget (₹)',
      'Required Equipment',
      'Status'
    ];

    const rows = events.map((evt) => [
      evt.id,
      evt.title,
      clubNameById.get(evt.clubId) || evt.clubId,
      evt.category,
      evt.date,
      evt.timeSlotId,
      venueNameById.get(evt.venueId) || evt.venueId,
      evt.audiencePool,
      evt.expectedAttendance,
      formatInr(evt.estimatedBudget),
      (evt.requiredEquipment || []).join('; '),
      evt.status
    ]);

    const csv = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="campussync-schedule.csv"');
    res.status(200).send(csv);
  });

  /**
   * POST /api/events/analyze — Runs CSP evaluation, attendance prediction,
   * slot recommendations, and approval workflow generation without mutating state.
   */
  router.post('/events/analyze', validateEventPayload, (req, res) => {
    const candidate = req.sanitizedEvent;
    const evaluation = evaluateEvent(candidate, events, campusConfig);
    const prediction = predictAttendance(candidate, events, campusConfig);
    const recommendations = recommendSlots(candidate, events, campusConfig, 5);
    const workflow = generateApprovalWorkflow(candidate, evaluation, campusConfig);

    res.status(200).json({
      candidate,
      evaluation,
      prediction,
      recommendations,
      workflow
    });
  });

  /**
   * POST /api/events — Schedules a new event if all hard CSP constraints pass.
   * Returns 201 Created on success or 409 Conflict with ranked alternatives if blocked.
   */
  router.post('/events', validateEventPayload, (req, res) => {
    const candidate = req.sanitizedEvent;
    const evaluation = evaluateEvent(candidate, events, campusConfig);
    const prediction = predictAttendance(candidate, events, campusConfig);
    const workflow = generateApprovalWorkflow(candidate, evaluation, campusConfig);

    if (!evaluation.isValid) {
      const recommendations = recommendSlots(candidate, events, campusConfig, 5);
      return res.status(409).json({
        error: 'Event violates one or more hard campus scheduling constraints.',
        evaluation,
        prediction,
        recommendations,
        workflow
      });
    }

    const newEvent = {
      id: `evt-${crypto.randomUUID().slice(0, 8)}`,
      ...candidate,
      status: evaluation.softWarnings.length > 0 ? 'review-flagged' : 'approved',
      createdAt: new Date().toISOString()
    };

    events.push(newEvent);
    const analytics = computeCampusAnalytics(events, campusConfig);

    return res.status(201).json({
      event: newEvent,
      evaluation,
      prediction,
      workflow,
      analytics
    });
  });

  /**
   * POST /api/events/reset — Resets in-memory schedule back to clean seed data.
   */
  router.post('/events/reset', (_req, res) => {
    events = createSeedEvents();
    const analytics = computeCampusAnalytics(events, campusConfig);

    res.status(200).json({
      message: 'Campus schedule reset to default seed dataset.',
      events,
      analytics
    });
  });

  /**
   * DELETE /api/events/:id — Removes a scheduled event by ID.
   */
  router.delete('/events/:id', (req, res) => {
    const targetId = sanitizeString(req.params.id, 64);
    const idx = events.findIndex((evt) => evt.id === targetId);

    if (idx === -1) {
      return res.status(404).json({
        error: `Event "${targetId}" not found.`
      });
    }

    const [removed] = events.splice(idx, 1);
    const analytics = computeCampusAnalytics(events, campusConfig);

    return res.status(200).json({
      removed,
      analytics
    });
  });

  return router;
}
