/**
 * @fileoverview Static campus configuration, resource catalog, academic blackout
 * calendar, policy thresholds, and deterministic seed events for CampusSync.
 */

/**
 * Campus venues with capacities, acoustic profiles, accessibility status,
 * and installed AV/computing equipment.
 * @type {ReadonlyArray<Object>}
 */
export const VENUES = Object.freeze([
  {
    id: 'main-aud',
    name: 'Main Auditorium',
    building: 'Founders Hall',
    capacity: 450,
    type: 'auditorium',
    equipment: ['projector', 'audio', 'livestream', 'stage'],
    accessible: true,
    noiseLevel: 'moderate'
  },
  {
    id: 'student-union',
    name: 'Student Union Ballroom',
    building: 'Campus Center',
    capacity: 220,
    type: 'hall',
    equipment: ['projector', 'audio', 'stage', 'livestream'],
    accessible: true,
    noiseLevel: 'high'
  },
  {
    id: 'innovation-hub',
    name: 'Innovation Commons',
    building: 'Engineering Nexus',
    capacity: 150,
    type: 'hall',
    equipment: ['projector', 'audio', 'livestream', 'whiteboard'],
    accessible: true,
    noiseLevel: 'moderate'
  },
  {
    id: 'cs-lab-101',
    name: 'Turing Computing Lab 101',
    building: 'Science & Tech Wing',
    capacity: 60,
    type: 'lab',
    equipment: ['computers', 'projector', 'whiteboard'],
    accessible: true,
    noiseLevel: 'quiet'
  },
  {
    id: 'seminar-b2',
    name: 'Engineering Seminar B2',
    building: 'Engineering Nexus',
    capacity: 45,
    type: 'seminar',
    equipment: ['projector', 'whiteboard'],
    accessible: true,
    noiseLevel: 'quiet'
  },
  {
    id: 'central-quad',
    name: 'Central Quad Pavilion',
    building: 'Outdoor Commons',
    capacity: 300,
    type: 'outdoor',
    equipment: ['audio', 'stage'],
    accessible: true,
    noiseLevel: 'high'
  }
]);

/**
 * Standardized campus scheduling blocks.
 * @type {ReadonlyArray<Object>}
 */
export const TIME_SLOTS = Object.freeze([
  { id: '09:00-11:00', label: '09:00 – 11:00 (Morning Block)', start: '09:00', end: '11:00', desirability: 0.78 },
  { id: '11:30-13:30', label: '11:30 – 13:30 (Midday Peak)', start: '11:30', end: '13:30', desirability: 0.96 },
  { id: '14:00-16:00', label: '14:00 – 16:00 (Afternoon Block)', start: '14:00', end: '16:00', desirability: 0.88 },
  { id: '16:30-18:30', label: '16:30 – 18:30 (Club Hour)', start: '16:30', end: '18:30', desirability: 1.02 },
  { id: '19:00-21:00', label: '19:00 – 21:00 (Evening Prime)', start: '19:00', end: '21:00', desirability: 1.08 }
]);

/**
 * Target campus audience cohorts used to detect demographic overlap
 * and attendance cannibalization.
 * @type {ReadonlyArray<Object>}
 */
export const AUDIENCE_POOLS = Object.freeze([
  { id: 'all-campus', label: 'All Campus Students', population: 3500 },
  { id: 'cs-eng', label: 'CS & Engineering', population: 950 },
  { id: 'business', label: 'Business & Economics', population: 700 },
  { id: 'arts-design', label: 'Arts, Media & Design', population: 550 },
  { id: 'sciences', label: 'Natural Sciences', population: 600 },
  { id: 'first-year', label: 'First-Year Cohort', population: 850 },
  { id: 'grad-research', label: 'Graduate & Research', population: 450 }
]);

/**
 * Registered campus student organizations.
 * @type {ReadonlyArray<Object>}
 */
export const CLUBS = Object.freeze([
  { id: 'acm', name: 'ACM Computing Society', focus: 'Technology' },
  { id: 'robotics', name: 'Autonomous Robotics Guild', focus: 'Engineering' },
  { id: 'finance-soc', name: 'Campus Finance & Venture Club', focus: 'Business' },
  { id: 'drama-guild', name: 'Performing Arts & Drama Guild', focus: 'Cultural' },
  { id: 'eco-alliance', name: 'Sustainability & Eco Alliance', focus: 'Civic' },
  { id: 'career-net', name: 'Career & Alumni Network', focus: 'Career' }
]);

/**
 * Supported event categories.
 * @type {ReadonlyArray<string>}
 */
export const CATEGORIES = Object.freeze([
  'Academic',
  'Hackathon',
  'Cultural',
  'Career',
  'Sports',
  'Workshop',
  'Social'
]);

/**
 * Available campus equipment tags.
 * @type {ReadonlyArray<string>}
 */
export const EQUIPMENT_LIST = Object.freeze([
  'projector',
  'audio',
  'livestream',
  'computers',
  'stage',
  'whiteboard'
]);

/**
 * Academic blackout dates (hard blocks for exams/closures, soft warnings for reading days).
 * @type {ReadonlyArray<Object>}
 */
export const BLACKOUT_DATES = Object.freeze([
  { date: '2026-12-13', reason: 'Pre-Finals Reading & Quiet Study Day', severity: 'soft' },
  { date: '2026-12-14', reason: 'Fall Final Examinations (Day 1)', severity: 'hard' },
  { date: '2026-12-15', reason: 'Fall Final Examinations (Day 2)', severity: 'hard' },
  { date: '2026-12-16', reason: 'Fall Final Examinations (Day 3)', severity: 'hard' },
  { date: '2026-12-17', reason: 'Fall Final Examinations (Day 4)', severity: 'hard' },
  { date: '2026-12-18', reason: 'Fall Final Examinations (Day 5)', severity: 'hard' },
  { date: '2026-12-25', reason: 'Winter Campus Holiday Closure', severity: 'hard' }
]);

/**
 * Campus governance policies and numerical limits.
 * @type {Readonly<Object>}
 */
export const POLICIES = Object.freeze({
  clubBudgetCap: 50000,
  facultyAdvisorThreshold: 10000,
  deanApprovalThreshold: 25000,
  highBudgetThreshold: 10000,
  largeCrowdThreshold: 200,
  underutilizationRatio: 0.25,
  peakCampusConcurrency: 400
});

/**
 * Initial conflict-free seed events representing a live campus calendar.
 * @type {ReadonlyArray<Object>}
 */
const SEED_EVENTS = [
  {
    id: 'evt-1001',
    title: 'AI Systems & Cloud Architecture Summit',
    clubId: 'acm',
    category: 'Academic',
    date: '2026-12-09',
    timeSlotId: '14:00-16:00',
    venueId: 'main-aud',
    audiencePool: 'cs-eng',
    expectedAttendance: 320,
    estimatedBudget: 18000,
    requiredEquipment: ['projector', 'audio', 'livestream'],
    requiresAccessibleVenue: true,
    hasRefreshments: true,
    notes: 'Keynote with cloud engineering alumni panel.',
    status: 'approved',
    createdAt: '2026-12-01T10:00:00.000Z'
  },
  {
    id: 'evt-1002',
    title: 'ROS2 Autonomous Rover Hands-On Lab',
    clubId: 'robotics',
    category: 'Workshop',
    date: '2026-12-09',
    timeSlotId: '16:30-18:30',
    venueId: 'cs-lab-101',
    audiencePool: 'cs-eng',
    expectedAttendance: 48,
    estimatedBudget: 6500,
    requiredEquipment: ['computers', 'projector'],
    requiresAccessibleVenue: true,
    hasRefreshments: false,
    notes: 'Bring student ID for lab hardware checkout.',
    status: 'approved',
    createdAt: '2026-12-01T11:30:00.000Z'
  },
  {
    id: 'evt-1003',
    title: 'Venture Capital Pitch & Case Finals',
    clubId: 'finance-soc',
    category: 'Career',
    date: '2026-12-10',
    timeSlotId: '16:30-18:30',
    venueId: 'innovation-hub',
    audiencePool: 'business',
    expectedAttendance: 120,
    estimatedBudget: 14000,
    requiredEquipment: ['projector', 'audio', 'livestream'],
    requiresAccessibleVenue: true,
    hasRefreshments: true,
    notes: 'Seed-stage judging panel with regional founders.',
    status: 'approved',
    createdAt: '2026-12-02T09:15:00.000Z'
  },
  {
    id: 'evt-1004',
    title: 'Winter Solstice Acoustic Showcase',
    clubId: 'drama-guild',
    category: 'Cultural',
    date: '2026-12-11',
    timeSlotId: '19:00-21:00',
    venueId: 'student-union',
    audiencePool: 'arts-design',
    expectedAttendance: 185,
    estimatedBudget: 16500,
    requiredEquipment: ['audio', 'stage'],
    requiresAccessibleVenue: true,
    hasRefreshments: true,
    notes: 'Open-mic and ensemble sets in the Ballroom.',
    status: 'approved',
    createdAt: '2026-12-02T14:20:00.000Z'
  },
  {
    id: 'evt-1005',
    title: 'Zero-Waste Campus Design Sprint',
    clubId: 'eco-alliance',
    category: 'Hackathon',
    date: '2026-12-12',
    timeSlotId: '11:30-13:30',
    venueId: 'innovation-hub',
    audiencePool: 'first-year',
    expectedAttendance: 95,
    estimatedBudget: 9000,
    requiredEquipment: ['projector', 'whiteboard'],
    requiresAccessibleVenue: true,
    hasRefreshments: true,
    notes: 'Cross-disciplinary sustainability prototyping.',
    status: 'approved',
    createdAt: '2026-12-03T16:00:00.000Z'
  },
  {
    id: 'evt-1006',
    title: 'Tech & Biotech Recruiting Mixer',
    clubId: 'career-net',
    category: 'Career',
    date: '2026-12-12',
    timeSlotId: '16:30-18:30',
    venueId: 'student-union',
    audiencePool: 'sciences',
    expectedAttendance: 170,
    estimatedBudget: 12000,
    requiredEquipment: ['projector', 'audio'],
    requiresAccessibleVenue: true,
    hasRefreshments: true,
    notes: 'Resume reviews and employer booths.',
    status: 'approved',
    createdAt: '2026-12-04T08:45:00.000Z'
  },
  {
    id: 'evt-1007',
    title: 'Post-Finals Winter Lantern Festival',
    clubId: 'eco-alliance',
    category: 'Social',
    date: '2026-12-19',
    timeSlotId: '19:00-21:00',
    venueId: 'central-quad',
    audiencePool: 'all-campus',
    expectedAttendance: 260,
    estimatedBudget: 19500,
    requiredEquipment: ['audio', 'stage'],
    requiresAccessibleVenue: true,
    hasRefreshments: true,
    notes: 'Solar-powered outdoor celebration after finals.',
    status: 'approved',
    createdAt: '2026-12-05T12:10:00.000Z'
  }
];

/**
 * Returns the full immutable campus configuration bundle.
 * @returns {Object} Campus venues, time slots, audiences, clubs, categories, equipment, blackouts, and policies.
 */
export function getCampusConfig() {
  return {
    venues: VENUES,
    timeSlots: TIME_SLOTS,
    audiencePools: AUDIENCE_POOLS,
    clubs: CLUBS,
    categories: CATEGORIES,
    equipmentList: EQUIPMENT_LIST,
    blackoutDates: BLACKOUT_DATES,
    policies: POLICIES
  };
}

/**
 * Creates a fresh deep copy of the seed events list.
 * @returns {Array<Object>} Cloned seed events array.
 */
export function createSeedEvents() {
  return SEED_EVENTS.map((evt) => ({
    ...evt,
    requiredEquipment: [...evt.requiredEquipment]
  }));
}
