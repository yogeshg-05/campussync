import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getCampusConfig, createSeedEvents } from '../src/data/campusData.js';
import {
  buildConflictIndex,
  calculateAudienceOverlap,
  evaluateEvent,
  predictAttendance,
  recommendSlots,
  generateApprovalWorkflow,
  computeCampusAnalytics
} from '../src/engine/scheduler.js';

const config = getCampusConfig();

function makeValidCandidate(overrides = {}) {
  return {
    title: 'Cloud Native Study Jam',
    clubId: 'acm',
    category: 'Workshop',
    date: '2026-12-10',
    timeSlotId: '19:00-21:00',
    venueId: 'innovation-hub',
    audiencePool: 'cs-eng',
    expectedAttendance: 110,
    estimatedBudget: 5000,
    requiredEquipment: ['projector'],
    requiresAccessibleVenue: true,
    hasRefreshments: true,
    notes: '',
    ...overrides
  };
}

describe('CSP Scheduler Engine — Unit Tests', () => {
  it('builds O(1) Map/Set conflict indexes accurately', () => {
    const events = createSeedEvents();
    const index = buildConflictIndex(events, config);

    assert.equal(index.venueSlotMap.has('2026-12-09|14:00-16:00|main-aud'), true);
    assert.equal(index.blackoutMap.get('2026-12-14')?.severity, 'hard');
    assert.equal(index.clubBudgetMap.get('acm'), 18000);
    assert.equal(index.venueEquipmentSetMap.get('cs-lab-101')?.has('computers'), true);
  });

  it('approves a valid non-conflicting candidate with status optimal', () => {
    const events = createSeedEvents();
    const candidate = makeValidCandidate();
    const result = evaluateEvent(candidate, events, config);

    assert.equal(result.isValid, true);
    assert.equal(result.status, 'optimal');
    assert.equal(result.hardConflicts.length, 0);
    assert.equal(result.softWarnings.length, 0);
  });

  it('detects hard VENUE_CONFLICT via O(1) lookup', () => {
    const events = createSeedEvents();
    const candidate = makeValidCandidate({
      date: '2026-12-09',
      timeSlotId: '14:00-16:00',
      venueId: 'main-aud',
      clubId: 'finance-soc',
      audiencePool: 'business'
    });
    const result = evaluateEvent(candidate, events, config);

    assert.equal(result.isValid, false);
    assert.equal(result.status, 'blocked');
    assert.ok(result.hardConflicts.some((c) => c.code === 'VENUE_CONFLICT'));
  });

  it('detects CAPACITY_EXCEEDED and MISSING_EQUIPMENT hard constraints', () => {
    const events = createSeedEvents();
    const candidate = makeValidCandidate({
      venueId: 'seminar-b2',
      expectedAttendance: 120,
      requiredEquipment: ['computers', 'livestream']
    });
    const result = evaluateEvent(candidate, events, config);

    assert.equal(result.isValid, false);
    assert.ok(result.hardConflicts.some((c) => c.code === 'CAPACITY_EXCEEDED'));
    assert.ok(result.hardConflicts.some((c) => c.code === 'MISSING_EQUIPMENT'));
  });

  it('detects EXAM_BLACKOUT on finals week dates and soft READING_DAY_CAUTION', () => {
    const events = createSeedEvents();
    const hardBlackout = evaluateEvent(
      makeValidCandidate({ date: '2026-12-15' }),
      events,
      config
    );
    assert.equal(hardBlackout.isValid, false);
    assert.ok(hardBlackout.hardConflicts.some((c) => c.code === 'EXAM_BLACKOUT'));

    const softBlackout = evaluateEvent(
      makeValidCandidate({ date: '2026-12-13' }),
      events,
      config
    );
    assert.equal(softBlackout.isValid, true);
    assert.ok(softBlackout.softWarnings.some((w) => w.code === 'READING_DAY_CAUTION'));
  });

  it('detects CLUB_CONFLICT and BUDGET_CAP_EXCEEDED hard constraints with ₹ formatting', () => {
    const events = createSeedEvents();
    const candidate = makeValidCandidate({
      clubId: 'acm',
      date: '2026-12-09',
      timeSlotId: '14:00-16:00',
      venueId: 'innovation-hub',
      estimatedBudget: 35000
    });
    const result = evaluateEvent(candidate, events, config);

    assert.equal(result.isValid, false);
    assert.ok(result.hardConflicts.some((c) => c.code === 'CLUB_CONFLICT'));
    const budgetConflict = result.hardConflicts.find((c) => c.code === 'BUDGET_CAP_EXCEEDED');
    assert.ok(budgetConflict);
    assert.ok(budgetConflict.message.includes('₹50,000'));
    assert.ok(budgetConflict.message.includes('₹18,000'));
  });

  it('flags soft AUDIENCE_OVERLAP, UNDERUTILIZED_VENUE, and QUIET_ZONE_RISK warnings', () => {
    const events = createSeedEvents();
    const candidate = makeValidCandidate({
      date: '2026-12-09',
      timeSlotId: '14:00-16:00',
      venueId: 'cs-lab-101',
      clubId: 'drama-guild',
      category: 'Cultural',
      audiencePool: 'cs-eng',
      expectedAttendance: 10
    });
    const result = evaluateEvent(candidate, events, config);

    assert.equal(result.isValid, true);
    assert.equal(result.status, 'warning');
    assert.ok(result.softWarnings.some((w) => w.code === 'AUDIENCE_OVERLAP'));
    assert.ok(result.softWarnings.some((w) => w.code === 'UNDERUTILIZED_VENUE'));
    assert.ok(result.softWarnings.some((w) => w.code === 'QUIET_ZONE_RISK'));
  });

  it('calculates audience overlap ratios deterministically', () => {
    assert.equal(calculateAudienceOverlap('cs-eng', 'cs-eng'), 1);
    assert.equal(calculateAudienceOverlap('all-campus', 'business'), 0.65);
    assert.equal(calculateAudienceOverlap('arts-design', 'business'), 0);
  });

  it('predicts bounded attendance and lowers turnout under concurrent cannibalization', () => {
    const events = createSeedEvents();
    const quietSlotPrediction = predictAttendance(
      makeValidCandidate({ date: '2026-12-10', timeSlotId: '19:00-21:00', audiencePool: 'cs-eng' }),
      events,
      config
    );
    const competingSlotPrediction = predictAttendance(
      makeValidCandidate({ date: '2026-12-09', timeSlotId: '14:00-16:00', audiencePool: 'cs-eng' }),
      events,
      config
    );

    assert.ok(quietSlotPrediction.predictedAttendance > competingSlotPrediction.predictedAttendance);
    assert.ok(quietSlotPrediction.minEstimate <= quietSlotPrediction.predictedAttendance);
    assert.ok(quietSlotPrediction.predictedAttendance <= quietSlotPrediction.maxEstimate);
  });

  it('recommends conflict-free ranked alternative slots when requested slot is blocked', () => {
    const events = createSeedEvents();
    const blocked = makeValidCandidate({
      date: '2026-12-09',
      timeSlotId: '14:00-16:00',
      venueId: 'main-aud',
      expectedAttendance: 130,
      requiredEquipment: ['projector', 'audio']
    });
    const recs = recommendSlots(blocked, events, config, 5);

    assert.equal(recs.length, 5);
    for (let i = 0; i < recs.length; i += 1) {
      const check = evaluateEvent(
        { ...blocked, date: recs[i].date, timeSlotId: recs[i].timeSlotId, venueId: recs[i].venueId },
        events,
        config
      );
      assert.equal(check.isValid, true);
      if (i > 0) {
        assert.ok(recs[i - 1].score >= recs[i].score);
      }
    }
  });

  it('generates multi-department approval workflows across INR tiers (<₹10k, ₹10k–₹25k, >₹25k)', () => {
    const events = createSeedEvents();

    // Auto-Approved tier (< ₹10,000)
    const lowBudgetEvent = makeValidCandidate({ estimatedBudget: 6500 });
    const lowEval = evaluateEvent(lowBudgetEvent, events, config);
    const lowWorkflow = generateApprovalWorkflow(lowBudgetEvent, lowEval, config);
    assert.ok(lowWorkflow[0].reason.includes('Auto-Approved'));

    // Faculty Advisor tier (₹10,000 – ₹25,000)
    const midBudgetEvent = makeValidCandidate({ estimatedBudget: 18000 });
    const midEval = evaluateEvent(midBudgetEvent, events, config);
    const midWorkflow = generateApprovalWorkflow(midBudgetEvent, midEval, config);
    assert.ok(midWorkflow.some((s) => s.department === 'Faculty Advisor & Finance Review'));

    // Dean Approval tier (> ₹25,000) plus Crowd & AV rules
    const highRiskEvent = makeValidCandidate({
      venueId: 'central-quad',
      expectedAttendance: 250,
      estimatedBudget: 28500,
      requiredEquipment: ['audio', 'stage']
    });
    const evalResult = evaluateEvent(highRiskEvent, events, config);
    const workflow = generateApprovalWorkflow(highRiskEvent, evalResult, config);
    const depts = workflow.map((s) => s.department);

    assert.ok(depts.includes('Student Activities Office (SAO)'));
    assert.ok(depts.includes('Dean Approval & Campus Finance Board'));
    assert.ok(depts.includes('Campus Safety & Facilities Operations'));
    assert.ok(depts.includes('AV & Media Production Services'));
  });

  it('computes campus analytics and club budget usage accurately in INR', () => {
    const events = createSeedEvents();
    const analytics = computeCampusAnalytics(events, config);

    assert.equal(analytics.totalEvents, events.length);
    assert.equal(analytics.conflictFreeRate, 100);
    assert.ok(analytics.totalExpectedAttendance > 0);
    const acmBudget = analytics.clubBudgets.find((b) => b.clubId === 'acm');
    assert.equal(acmBudget?.spent, 18000);
    assert.equal(acmBudget?.remaining, 32000);
    assert.equal(acmBudget?.cap, 50000);
  });
});
