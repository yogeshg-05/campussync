import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';

let server;
let baseUrl;

function validPayload(overrides = {}) {
  return {
    title: 'Sustainable Mobility Design Workshop',
    clubId: 'robotics',
    category: 'Workshop',
    date: '2026-12-10',
    timeSlotId: '19:00-21:00',
    venueId: 'innovation-hub',
    audiencePool: 'cs-eng',
    expectedAttendance: 90,
    estimatedBudget: 7500,
    requiredEquipment: ['projector', 'whiteboard'],
    requiresAccessibleVenue: true,
    hasRefreshments: true,
    notes: 'Open lab tables for prototyping.',
    ...overrides
  };
}

describe('CampusSync REST API — Integration Tests', () => {
  before(async () => {
    const app = createApp({ rateLimit: { max: 1000 } });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('GET /api/health returns 200 and security headers (Helmet CSP)', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);

    const csp = res.headers.get('content-security-policy');
    assert.ok(csp && csp.includes("default-src 'self'"));
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-powered-by'), null);

    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'campussync');
  });

  it('GET /api/metadata returns venues, slots, clubs, blackouts, and policies', async () => {
    const res = await fetch(`${baseUrl}/api/metadata`);
    assert.equal(res.status, 200);
    const meta = await res.json();

    assert.ok(Array.isArray(meta.venues) && meta.venues.length >= 5);
    assert.ok(Array.isArray(meta.timeSlots) && meta.timeSlots.length >= 4);
    assert.ok(Array.isArray(meta.blackoutDates) && meta.blackoutDates.length >= 1);
    assert.equal(meta.policies.clubBudgetCap, 50000);
  });

  it('GET /api/events returns seed events and analytics', async () => {
    const res = await fetch(`${baseUrl}/api/events`);
    assert.equal(res.status, 200);
    const data = await res.json();

    assert.ok(data.events.length >= 7);
    assert.equal(data.analytics.conflictFreeRate, 100);
  });

  it('POST /api/events/analyze returns evaluation, prediction, recommendations, and workflow without mutating state', async () => {
    const beforeCount = (await (await fetch(`${baseUrl}/api/events`)).json()).totalCount;

    const res = await fetch(`${baseUrl}/api/events/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload())
    });
    assert.equal(res.status, 200);

    const data = await res.json();
    assert.equal(data.evaluation.isValid, true);
    assert.ok(data.prediction.predictedAttendance > 0);
    assert.ok(Array.isArray(data.recommendations) && data.recommendations.length > 0);
    assert.ok(Array.isArray(data.workflow) && data.workflow.length >= 1);

    const afterCount = (await (await fetch(`${baseUrl}/api/events`)).json()).totalCount;
    assert.equal(afterCount, beforeCount);
  });

  it('POST /api/events creates an event (201) and rejects duplicate booking with 409 Conflict', async () => {
    const payload = validPayload({ title: '<b>Quantum</b> Computing Seminar' });
    const createRes = await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    assert.equal(createRes.status, 201);

    const created = await createRes.json();
    assert.equal(created.event.title, 'Quantum Computing Seminar');
    assert.ok(created.event.id.startsWith('evt-'));

    // Attempt to double-book the exact same slot and venue
    const conflictRes = await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        validPayload({
          title: 'Conflicting Club Meetup',
          clubId: 'finance-soc'
        })
      )
    });
    assert.equal(conflictRes.status, 409);
    const conflictBody = await conflictRes.json();
    assert.equal(conflictBody.evaluation.isValid, false);
    assert.ok(conflictBody.recommendations.length > 0);

    // Cleanup via DELETE
    const delRes = await fetch(`${baseUrl}/api/events/${created.event.id}`, {
      method: 'DELETE'
    });
    assert.equal(delRes.status, 200);
  });

  it('POST /api/events rejects invalid inputs with 400 Bad Request', async () => {
    const badRes = await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        validPayload({
          title: '<script>alert(1)</script>',
          date: '2026-02-30',
          expectedAttendance: -10,
          venueId: 'nonexistent-room'
        })
      )
    });
    assert.equal(badRes.status, 400);
    const errBody = await badRes.json();
    assert.equal(errBody.error, 'Validation failed');
    assert.ok(errBody.details.length >= 3);
  });

  it('DELETE /api/events/:id returns 404 for unknown ID', async () => {
    const res = await fetch(`${baseUrl}/api/events/evt-does-not-exist`, {
      method: 'DELETE'
    });
    assert.equal(res.status, 404);
  });

  it('GET /api/events/export streams RFC-4180 CSV with formula-injection protection', async () => {
    await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPayload({ title: '=CMD("calc") Formula Test' }))
    });

    const csvRes = await fetch(`${baseUrl}/api/events/export`);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get('content-type')?.includes('text/csv'));

    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Event ID,Title,Club'));
    assert.ok(csvText.includes('Estimated Budget (₹)'));
    assert.ok(csvText.includes('₹18,000'));
    assert.ok(csvText.includes("'=CMD"));
  });

  it('POST /api/events/reset restores initial seed events', async () => {
    const resetRes = await fetch(`${baseUrl}/api/events/reset`, { method: 'POST' });
    assert.equal(resetRes.status, 200);
    const data = await resetRes.json();
    assert.equal(data.events.length, 7);
  });

  it('returns 400 on malformed JSON and 404 on unknown API routes', async () => {
    const malformedRes = await fetch(`${baseUrl}/api/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json'
    });
    assert.equal(malformedRes.status, 400);

    const notFoundRes = await fetch(`${baseUrl}/api/unknown-route`);
    assert.equal(notFoundRes.status, 404);
  });

  it('serves static HTML dashboard with WCAG landmarks', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('Skip to main content'));
    assert.ok(html.includes('role="tablist"'));
  });
});
