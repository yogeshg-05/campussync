/**
 * @fileoverview Pure, stateless Constraint Satisfaction Problem (CSP) scheduling engine,
 * O(1) Map/Set conflict indexer, attendance predictor, slot recommender, and automated
 * approval workflow generator for CampusSync.
 */

const HIGH_NOISE_CATEGORIES = new Set(['Cultural', 'Sports', 'Social']);

const CATEGORY_ATTENDANCE_FACTORS = Object.freeze({
  Academic: 0.95,
  Hackathon: 1.05,
  Cultural: 1.12,
  Career: 1.08,
  Sports: 1.1,
  Workshop: 0.92,
  Social: 1.15
});

/**
 * Formats a numeric amount in Indian Rupees using the `en-IN` locale.
 * @param {number|string} amount - Amount in INR.
 * @returns {string} Formatted currency string (e.g., `₹50,000`).
 */
export function formatInr(amount) {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

/**
 * Checks whether two audience pools overlap demographically.
 * `all-campus` overlaps with every cohort; identical pools always overlap.
 * @param {string} poolA - First audience pool ID.
 * @param {string} poolB - Second audience pool ID.
 * @returns {number} Overlap factor in [0, 1] (0 = disjoint, 1 = complete overlap).
 */
export function calculateAudienceOverlap(poolA, poolB) {
  if (!poolA || !poolB) return 0;
  if (poolA === poolB) return 1.0;
  if (poolA === 'all-campus' || poolB === 'all-campus') return 0.65;
  if (
    (poolA === 'first-year' && ['cs-eng', 'business', 'sciences', 'arts-design'].includes(poolB)) ||
    (poolB === 'first-year' && ['cs-eng', 'business', 'sciences', 'arts-design'].includes(poolA))
  ) {
    return 0.3;
  }
  if (
    (poolA === 'cs-eng' && poolB === 'sciences') ||
    (poolA === 'sciences' && poolB === 'cs-eng')
  ) {
    return 0.25;
  }
  return 0;
}

/**
 * Builds O(1) lookup indexes over scheduled events and campus configuration.
 * @param {Array<Object>} events - Currently scheduled events.
 * @param {Object} campusConfig - Campus configuration object.
 * @returns {Object} Indexed Maps and Sets for constant-time constraint evaluation.
 */
export function buildConflictIndex(events, campusConfig) {
  const venueMap = new Map(campusConfig.venues.map((v) => [v.id, v]));
  const slotMap = new Map(campusConfig.timeSlots.map((s) => [s.id, s]));
  const audienceMap = new Map(campusConfig.audiencePools.map((a) => [a.id, a]));
  const clubMap = new Map(campusConfig.clubs.map((c) => [c.id, c]));
  const blackoutMap = new Map(campusConfig.blackoutDates.map((b) => [b.date, b]));

  const venueSlotMap = new Map();
  const clubSlotMap = new Map();
  const dateSlotEventsMap = new Map();
  const clubBudgetMap = new Map();

  for (const evt of events) {
    const venueSlotKey = `${evt.date}|${evt.timeSlotId}|${evt.venueId}`;
    venueSlotMap.set(venueSlotKey, evt);

    const clubSlotKey = `${evt.date}|${evt.timeSlotId}|${evt.clubId}`;
    if (!clubSlotMap.has(clubSlotKey)) {
      clubSlotMap.set(clubSlotKey, []);
    }
    clubSlotMap.get(clubSlotKey).push(evt);

    const dateSlotKey = `${evt.date}|${evt.timeSlotId}`;
    if (!dateSlotEventsMap.has(dateSlotKey)) {
      dateSlotEventsMap.set(dateSlotKey, []);
    }
    dateSlotEventsMap.get(dateSlotKey).push(evt);

    const prevSpent = clubBudgetMap.get(evt.clubId) || 0;
    clubBudgetMap.set(evt.clubId, prevSpent + Number(evt.estimatedBudget || 0));
  }

  const venueEquipmentSetMap = new Map(
    campusConfig.venues.map((v) => [v.id, new Set(v.equipment)])
  );

  return {
    venueMap,
    slotMap,
    audienceMap,
    clubMap,
    blackoutMap,
    venueSlotMap,
    clubSlotMap,
    dateSlotEventsMap,
    clubBudgetMap,
    venueEquipmentSetMap
  };
}

/**
 * Evaluates a candidate event against all hard and soft CSP constraints.
 * Pure and stateless; accepts an optional precomputed index for batch recommendation speed.
 *
 * @param {Object} candidateEvent - Proposed event object.
 * @param {Array<Object>} existingEvents - Scheduled events list.
 * @param {Object} campusConfig - Campus configuration object.
 * @param {Object} [precomputedIndex] - Optional index from buildConflictIndex.
 * @returns {Object} Evaluation summary with hardConflicts, softWarnings, conflictScore, status, and isValid.
 */
export function evaluateEvent(candidateEvent, existingEvents, campusConfig, precomputedIndex = null) {
  const index = precomputedIndex || buildConflictIndex(existingEvents, campusConfig);
  const { policies } = campusConfig;
  const hardConflicts = [];
  const softWarnings = [];

  const venue = index.venueMap.get(candidateEvent.venueId);
  const slot = index.slotMap.get(candidateEvent.timeSlotId);
  const blackout = index.blackoutMap.get(candidateEvent.date);
  const requiredEq = Array.isArray(candidateEvent.requiredEquipment)
    ? candidateEvent.requiredEquipment
    : [];

  if (!venue) {
    hardConflicts.push({
      code: 'INVALID_VENUE',
      message: `Unknown venue "${candidateEvent.venueId}".`
    });
  }
  if (!slot) {
    hardConflicts.push({
      code: 'INVALID_SLOT',
      message: `Unknown time slot "${candidateEvent.timeSlotId}".`
    });
  }

  // 1. O(1) Hard Constraint: Exam / Holiday Blackout Date
  if (blackout) {
    if (blackout.severity === 'hard') {
      hardConflicts.push({
        code: 'EXAM_BLACKOUT',
        message: `${candidateEvent.date} is blocked: ${blackout.reason}.`
      });
    } else {
      softWarnings.push({
        code: 'READING_DAY_CAUTION',
        message: `${candidateEvent.date} is a soft-restricted day (${blackout.reason}); low-noise or academic programming is advised.`
      });
    }
  }

  // 2. O(1) Hard Constraint: Venue Double-Booking
  const venueSlotKey = `${candidateEvent.date}|${candidateEvent.timeSlotId}|${candidateEvent.venueId}`;
  const occupyingEvent = index.venueSlotMap.get(venueSlotKey);
  if (occupyingEvent && occupyingEvent.id !== candidateEvent.id) {
    hardConflicts.push({
      code: 'VENUE_CONFLICT',
      message: `${venue ? venue.name : candidateEvent.venueId} is already booked by "${occupyingEvent.title}" during ${candidateEvent.timeSlotId}.`
    });
  }

  // 3. O(1) Hard Constraint: Club Double-Booking
  const clubSlotKey = `${candidateEvent.date}|${candidateEvent.timeSlotId}|${candidateEvent.clubId}`;
  const sameClubConcurrent = (index.clubSlotMap.get(clubSlotKey) || []).filter(
    (e) => e.id !== candidateEvent.id
  );
  if (sameClubConcurrent.length > 0) {
    hardConflicts.push({
      code: 'CLUB_CONFLICT',
      message: `Club already has "${sameClubConcurrent[0].title}" scheduled in ${candidateEvent.timeSlotId} on ${candidateEvent.date}.`
    });
  }

  // 4. O(1) Hard Constraint: Club Term Budget Cap
  const currentSpent = index.clubBudgetMap.get(candidateEvent.clubId) || 0;
  const proposedBudget = Number(candidateEvent.estimatedBudget || 0);
  const projectedSpent = currentSpent + proposedBudget;
  if (projectedSpent > policies.clubBudgetCap) {
    hardConflicts.push({
      code: 'BUDGET_CAP_EXCEEDED',
      message: `Club term budget cap (${formatInr(policies.clubBudgetCap)}) exceeded: ${formatInr(currentSpent)} spent + ${formatInr(proposedBudget)} proposed = ${formatInr(projectedSpent)}.`
    });
  }

  if (venue) {
    // 5. Hard Constraint: Venue Capacity
    if (Number(candidateEvent.expectedAttendance) > venue.capacity) {
      hardConflicts.push({
        code: 'CAPACITY_EXCEEDED',
        message: `Expected attendance (${candidateEvent.expectedAttendance}) exceeds ${venue.name} capacity (${venue.capacity}).`
      });
    }

    // 6. O(1) Set Check: Missing Required Equipment
    const venueEqSet = index.venueEquipmentSetMap.get(venue.id) || new Set();
    const missingEq = requiredEq.filter((eq) => !venueEqSet.has(eq));
    if (missingEq.length > 0) {
      hardConflicts.push({
        code: 'MISSING_EQUIPMENT',
        message: `${venue.name} lacks required equipment: ${missingEq.join(', ')}.`
      });
    }

    // 7. Hard Constraint: Accessibility Requirement
    if (candidateEvent.requiresAccessibleVenue && !venue.accessible) {
      hardConflicts.push({
        code: 'ACCESSIBILITY_REQUIRED',
        message: `${venue.name} does not meet ADA accessibility requirements.`
      });
    }

    // Soft Constraint: Acoustic Mismatch
    if (venue.noiseLevel === 'quiet' && HIGH_NOISE_CATEGORIES.has(candidateEvent.category)) {
      softWarnings.push({
        code: 'QUIET_ZONE_RISK',
        message: `${candidateEvent.category} events may generate noise unsuitable for ${venue.name} (quiet zone).`
      });
    }

    // Soft Constraint: Space Underutilization
    const utilization = Number(candidateEvent.expectedAttendance) / venue.capacity;
    if (utilization < policies.underutilizationRatio) {
      softWarnings.push({
        code: 'UNDERUTILIZED_VENUE',
        message: `${venue.name} utilization is only ${Math.round(utilization * 100)}% (${candidateEvent.expectedAttendance}/${venue.capacity}); consider a right-sized room.`
      });
    }
  }

  // Soft Constraints across concurrent campus events in the same slot (O(k) where k = concurrent events in slot)
  const dateSlotKey = `${candidateEvent.date}|${candidateEvent.timeSlotId}`;
  const concurrentEvents = (index.dateSlotEventsMap.get(dateSlotKey) || []).filter(
    (e) => e.id !== candidateEvent.id
  );

  let totalConcurrentAttendance = Number(candidateEvent.expectedAttendance || 0);
  for (const other of concurrentEvents) {
    totalConcurrentAttendance += Number(other.expectedAttendance || 0);
    const overlap = calculateAudienceOverlap(candidateEvent.audiencePool, other.audiencePool);
    if (overlap >= 0.5) {
      softWarnings.push({
        code: 'AUDIENCE_OVERLAP',
        message: `High audience overlap (${Math.round(overlap * 100)}%) with concurrent event "${other.title}".`
      });
    }
  }

  if (totalConcurrentAttendance > policies.peakCampusConcurrency) {
    softWarnings.push({
      code: 'PEAK_CONGESTION',
      message: `Combined campus attendance in this slot reaches ${totalConcurrentAttendance} (threshold ${policies.peakCampusConcurrency}), straining transit and security.`
    });
  }

  const isValid = hardConflicts.length === 0;
  const conflictScore = hardConflicts.length * 100 + softWarnings.length * 15;
  const status = !isValid ? 'blocked' : softWarnings.length > 0 ? 'warning' : 'optimal';

  return {
    isValid,
    status,
    hardConflicts,
    softWarnings,
    conflictScore
  };
}

/**
 * Predicts realistic turnout using time-slot desirability, category appeal,
 * day-of-week timing, refreshments boost, competing audience cannibalization,
 * and venue capacity ceiling.
 *
 * @param {Object} candidateEvent - Proposed event object.
 * @param {Array<Object>} existingEvents - Scheduled events list.
 * @param {Object} campusConfig - Campus configuration object.
 * @param {Object} [precomputedIndex] - Optional index from buildConflictIndex.
 * @returns {Object} Predicted attendance, confidence, min/max bounds, and contributing factors.
 */
export function predictAttendance(candidateEvent, existingEvents, campusConfig, precomputedIndex = null) {
  const index = precomputedIndex || buildConflictIndex(existingEvents, campusConfig);
  const slot = index.slotMap.get(candidateEvent.timeSlotId);
  const venue = index.venueMap.get(candidateEvent.venueId);
  const blackout = index.blackoutMap.get(candidateEvent.date);
  const audience = index.audienceMap.get(candidateEvent.audiencePool);

  const base = Number(candidateEvent.expectedAttendance || 50);
  const factors = [];

  let multiplier = 1.0;

  // 1. Time slot desirability
  const slotFactor = slot ? slot.desirability : 1.0;
  multiplier *= slotFactor;
  factors.push({
    name: 'Time Slot Timing',
    impact: `${slotFactor >= 1 ? '+' : ''}${Math.round((slotFactor - 1) * 100)}%`,
    detail: slot ? slot.label : candidateEvent.timeSlotId
  });

  // 2. Category appeal
  const catFactor = CATEGORY_ATTENDANCE_FACTORS[candidateEvent.category] || 1.0;
  multiplier *= catFactor;
  factors.push({
    name: 'Category Demand',
    impact: `${catFactor >= 1 ? '+' : ''}${Math.round((catFactor - 1) * 100)}%`,
    detail: `${candidateEvent.category} engagement curve`
  });

  // 3. Day of week effect (UTC parse avoids timezone drift)
  const parsedDate = new Date(`${candidateEvent.date}T12:00:00Z`);
  const dayOfWeek = Number.isNaN(parsedDate.getTime()) ? 3 : parsedDate.getUTCDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  let dayFactor = 1.0;
  if (isWeekend && (candidateEvent.category === 'Academic' || candidateEvent.category === 'Career')) {
    dayFactor = 0.85;
  } else if ((dayOfWeek === 5 || isWeekend) && (candidateEvent.category === 'Cultural' || candidateEvent.category === 'Social')) {
    dayFactor = 1.1;
  }
  if (dayFactor !== 1.0) {
    multiplier *= dayFactor;
    factors.push({
      name: 'Day-of-Week Pattern',
      impact: `${dayFactor >= 1 ? '+' : ''}${Math.round((dayFactor - 1) * 100)}%`,
      detail: isWeekend ? 'Weekend scheduling adjustment' : 'Friday evening social boost'
    });
  }

  // 4. Refreshments / Food incentive
  if (candidateEvent.hasRefreshments) {
    multiplier *= 1.08;
    factors.push({
      name: 'Refreshments Provided',
      impact: '+8%',
      detail: 'Catering increases student walk-in conversion'
    });
  }

  // 5. Competing concurrent events (cannibalization)
  const dateSlotKey = `${candidateEvent.date}|${candidateEvent.timeSlotId}`;
  const concurrentEvents = (index.dateSlotEventsMap.get(dateSlotKey) || []).filter(
    (e) => e.id !== candidateEvent.id
  );
  let cannibalization = 0;
  for (const other of concurrentEvents) {
    const overlap = calculateAudienceOverlap(candidateEvent.audiencePool, other.audiencePool);
    cannibalization += overlap * 0.18;
  }
  cannibalization = Math.min(cannibalization, 0.45);
  if (cannibalization > 0) {
    multiplier *= 1 - cannibalization;
    factors.push({
      name: 'Audience Cannibalization',
      impact: `-${Math.round(cannibalization * 100)}%`,
      detail: `${concurrentEvents.length} concurrent event(s) competing for attention`
    });
  }

  // 6. Soft blackout / Reading day dampening
  if (blackout && blackout.severity === 'soft') {
    multiplier *= 0.72;
    factors.push({
      name: 'Reading Day Proximity',
      impact: '-28%',
      detail: blackout.reason
    });
  }

  const rawEstimate = Math.round(base * multiplier);
  const audienceCap = audience ? audience.population : 3500;
  const uncappedEstimate = Math.min(rawEstimate, audienceCap);
  const predictedAttendance = venue
    ? Math.max(1, Math.min(uncappedEstimate, venue.capacity))
    : Math.max(1, uncappedEstimate);

  const spread = Math.max(4, Math.round(predictedAttendance * 0.12));
  const minEstimate = Math.max(1, predictedAttendance - spread);
  const maxEstimate = venue
    ? Math.min(venue.capacity, predictedAttendance + spread)
    : predictedAttendance + spread;

  const confidence = cannibalization > 0.25 ? 'Medium' : blackout ? 'Medium' : 'High';

  return {
    predictedAttendance,
    uncappedEstimate,
    confidence,
    minEstimate,
    maxEstimate,
    overflowRisk: venue ? uncappedEstimate > venue.capacity : false,
    factors
  };
}

/**
 * Generates candidate ISO dates centered around the requested date (±3 days),
 * excluding dates outside valid calendar ordering.
 * @param {string} centerDate - Requested YYYY-MM-DD date.
 * @returns {Array<string>} Array of candidate YYYY-MM-DD strings.
 */
function buildCandidateDates(centerDate) {
  const base = new Date(`${centerDate}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return [centerDate];
  }
  const offsets = [0, 1, -1, 2, -2, 3, -3];
  return offsets.map((offset) => {
    const d = new Date(base);
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  });
}

/**
 * Recommends top conflict-free (date, timeSlot, venue) combinations ranked by
 * optimization score (affinity to user preference, right-sized utilization,
 * predicted turnout, and zero soft warnings).
 *
 * @param {Object} candidateEvent - Proposed event parameters.
 * @param {Array<Object>} existingEvents - Scheduled events list.
 * @param {Object} campusConfig - Campus configuration object.
 * @param {number} [limit=5] - Maximum number of recommendations to return.
 * @returns {Array<Object>} Ranked list of feasible slot recommendations.
 */
export function recommendSlots(candidateEvent, existingEvents, campusConfig, limit = 5) {
  const index = buildConflictIndex(existingEvents, campusConfig);
  const candidateDates = buildCandidateDates(candidateEvent.date);
  const recommendations = [];

  for (const date of candidateDates) {
    // O(1) skip for hard blackout dates
    const blackout = index.blackoutMap.get(date);
    if (blackout && blackout.severity === 'hard') continue;

    for (const slot of campusConfig.timeSlots) {
      for (const venue of campusConfig.venues) {
        const trial = {
          ...candidateEvent,
          date,
          timeSlotId: slot.id,
          venueId: venue.id
        };

        const evaluation = evaluateEvent(trial, existingEvents, campusConfig, index);
        if (!evaluation.isValid) continue;

        const prediction = predictAttendance(trial, existingEvents, campusConfig, index);
        const utilization = Number(candidateEvent.expectedAttendance) / venue.capacity;
        const utilizationPct = Math.round(utilization * 100);

        // Scoring model (max ~100+)
        let score = 70;
        const reasons = [];

        // Capacity fit sweet spot: 55% to 90%
        if (utilization >= 0.55 && utilization <= 0.9) {
          score += 18;
          reasons.push(`Ideal room fit (${utilizationPct}% capacity)`);
        } else if (utilization > 0.9) {
          score += 10;
          reasons.push(`High density fit (${utilizationPct}% capacity)`);
        } else if (utilization >= 0.35) {
          score += 8;
        } else {
          score -= 8;
        }

        // Preference affinity bonuses
        if (date === candidateEvent.date) {
          score += 10;
          reasons.push('Matches requested date');
        }
        if (slot.id === candidateEvent.timeSlotId) {
          score += 6;
          reasons.push('Matches preferred time block');
        }
        if (venue.id === candidateEvent.venueId) {
          score += 6;
          reasons.push('Matches preferred venue');
        }

        // Turnout boost & clean warning penalty
        score += Math.round((slot.desirability - 0.75) * 20);
        if (evaluation.softWarnings.length === 0) {
          score += 10;
          reasons.push('Zero soft conflicts');
        } else {
          score -= evaluation.softWarnings.length * 12;
        }

        recommendations.push({
          date,
          timeSlotId: slot.id,
          timeSlotLabel: slot.label,
          venueId: venue.id,
          venueName: venue.name,
          venueCapacity: venue.capacity,
          score: Math.max(1, Math.min(100, score)),
          predictedAttendance: prediction.predictedAttendance,
          utilizationPct,
          softWarningCount: evaluation.softWarnings.length,
          reasons
        });
      }
    }
  }

  recommendations.sort((a, b) => b.score - a.score || b.predictedAttendance - a.predictedAttendance);
  return recommendations.slice(0, limit);
}

/**
 * Generates an automated multi-department approval workflow based on event
 * risk factors, budget size, crowd threshold, equipment, and soft conflicts.
 *
 * @param {Object} event - Candidate or scheduled event.
 * @param {Object} evaluation - Output from evaluateEvent.
 * @param {Object} campusConfig - Campus configuration object.
 * @returns {Array<Object>} Ordered approval routing steps with SLA hours.
 */
export function generateApprovalWorkflow(event, evaluation, campusConfig) {
  const { policies } = campusConfig;
  const venue = campusConfig.venues.find((v) => v.id === event.venueId);
  const requiredEq = Array.isArray(event.requiredEquipment) ? event.requiredEquipment : [];
  const budget = Number(event.estimatedBudget || 0);
  const advisorMin = policies.facultyAdvisorThreshold ?? 10000;
  const deanMin = policies.deanApprovalThreshold ?? 25000;

  const steps = [
    {
      step: 1,
      department: 'Student Activities Office (SAO)',
      role: 'Primary Event Coordinator',
      reason:
        budget < advisorMin
          ? `Standard registration; budget (${formatInr(budget)}) < ${formatInr(advisorMin)} is Auto-Approved`
          : 'Standard organization standing and calendar registration check',
      estimatedHours: 4,
      priority: 'standard',
      automatedCheck: !evaluation.isValid
        ? 'Blocked by Hard Conflicts'
        : budget < advisorMin
          ? `Auto-Approved (< ${formatInr(advisorMin)})`
          : 'Passed CSP Pre-Check'
    }
  ];

  let nextStep = 2;

  if (budget >= advisorMin && budget <= deanMin) {
    steps.push({
      step: nextStep++,
      department: 'Faculty Advisor & Finance Review',
      role: 'Faculty Advisor Sign-Off',
      reason: `Budget (${formatInr(budget)}) within ${formatInr(advisorMin)} – ${formatInr(deanMin)} Faculty Advisor tier`,
      estimatedHours: 16,
      priority: 'elevated',
      automatedCheck: 'Budget Cap Verified'
    });
  } else if (budget > deanMin) {
    steps.push({
      step: nextStep++,
      department: 'Dean Approval & Campus Finance Board',
      role: 'Dean of Student Affairs',
      reason: `Budget (${formatInr(budget)}) > ${formatInr(deanMin)} Dean Approval threshold`,
      estimatedHours: 36,
      priority: 'critical',
      automatedCheck: 'Budget Cap Verified'
    });
  }

  if (
    Number(event.expectedAttendance) >= policies.largeCrowdThreshold ||
    (venue && venue.type === 'outdoor')
  ) {
    steps.push({
      step: nextStep++,
      department: 'Campus Safety & Facilities Operations',
      role: 'Crowd & Logistics Marshal',
      reason:
        venue && venue.type === 'outdoor'
          ? 'Outdoor pavilion staging & weather contingency plan required'
          : `Projected crowd (${event.expectedAttendance}) >= ${policies.largeCrowdThreshold} safety threshold`,
      estimatedHours: 16,
      priority: 'elevated',
      automatedCheck: 'Venue Capacity Verified'
    });
  }

  if (requiredEq.some((eq) => ['livestream', 'audio', 'stage'].includes(eq))) {
    steps.push({
      step: nextStep++,
      department: 'AV & Media Production Services',
      role: 'Technical Lead',
      reason: `Technical provisioning required for: ${requiredEq.filter((eq) => ['livestream', 'audio', 'stage'].includes(eq)).join(', ')}`,
      estimatedHours: 8,
      priority: 'standard',
      automatedCheck: 'Hardware Compatibility Checked'
    });
  }

  if (evaluation.softWarnings.length > 0 || !evaluation.isValid) {
    steps.push({
      step: nextStep++,
      department: 'Dean of Students & Scheduling Mediation',
      role: 'Conflict Arbitrator',
      reason: !evaluation.isValid
        ? `${evaluation.hardConflicts.length} hard conflict(s) must be resolved before approval`
        : `${evaluation.softWarnings.length} soft warning(s) flagged for review`,
      estimatedHours: 12,
      priority: !evaluation.isValid ? 'critical' : 'elevated',
      automatedCheck: 'Manual Override or Reschedule Needed'
    });
  }

  return steps;
}

/**
 * Computes real-time campus-wide schedule analytics and per-club budget tracking.
 *
 * @param {Array<Object>} events - Currently scheduled events.
 * @param {Object} campusConfig - Campus configuration object.
 * @returns {Object} Summary analytics and per-club budget array.
 */
export function computeCampusAnalytics(events, campusConfig) {
  const index = buildConflictIndex(events, campusConfig);
  const totalEvents = events.length;

  let conflictFreeCount = 0;
  let totalExpectedAttendance = 0;
  let utilizationSum = 0;

  for (const evt of events) {
    const evalResult = evaluateEvent(evt, events, campusConfig, index);
    if (evalResult.isValid) conflictFreeCount += 1;

    const attendance = Number(evt.expectedAttendance || 0);
    totalExpectedAttendance += attendance;

    const venue = index.venueMap.get(evt.venueId);
    if (venue && venue.capacity > 0) {
      utilizationSum += Math.min(1, attendance / venue.capacity);
    }
  }

  const clubBudgets = campusConfig.clubs.map((club) => {
    const spent = index.clubBudgetMap.get(club.id) || 0;
    const cap = campusConfig.policies.clubBudgetCap;
    const remaining = Math.max(0, cap - spent);
    return {
      clubId: club.id,
      clubName: club.name,
      focus: club.focus,
      spent,
      cap,
      remaining,
      utilizationPct: Math.round((spent / cap) * 100)
    };
  });

  return {
    totalEvents,
    conflictFreeCount,
    conflictFreeRate: totalEvents === 0 ? 100 : Math.round((conflictFreeCount / totalEvents) * 100),
    totalExpectedAttendance,
    avgVenueUtilizationPct: totalEvents === 0 ? 0 : Math.round((utilizationSum / totalEvents) * 100),
    clubBudgets
  };
}
