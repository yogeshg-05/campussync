# CampusSync — Campus Event & Resource Conflict Optimizer
**Live Application:** https://campussync-2jx3.onrender.com
**CampusSync** is a production-grade full-stack scheduling and resource optimization platform built for the **"Build Smarter Ecosystems" (Campus Environment)** challenge. It eliminates double-bookings, exam-week collisions, hardware mismatches, audience cannibalization, and club budget overruns using an **O(1) Map/Set Constraint Satisfaction Problem (CSP) engine**, an explainable attendance forecast model, ranked alternative slot recovery, and automated multi-department approval routing.

---

## Architecture Overview

```mermaid
flowchart LR
    UI["Accessible Web UI (WCAG 2.1 AA)<br/>public/index.html + styles.css + app.js"]
    SEC["Security & Compression Layer<br/>Helmet CSP · Rate Limiter · Sanitizer · Gzip"]
    API["Express REST API<br/>src/routes/events.js"]
    CSP["Pure CSP & Analytics Engine<br/>src/engine/scheduler.js<br/>O(1) Map/Set Indexer"]
    DATA["In-Memory Seed & Policies<br/>src/data/campusData.js"]

    UI -->|"HTTPS / JSON"| SEC
    SEC --> API
    API -->|"evaluateEvent / predictAttendance<br/>recommendSlots / workflow"| CSP
    API -->|"Read / Mutate / Reset / CSV"| DATA
    CSP -->|"O(1) Index Lookup"| DATA
```

---

## Key Capabilities

### 1. O(1) CSP Conflict Detection Engine (`src/engine/scheduler.js`)
Builds constant-time `Map` and `Set` indexes (`venueSlotMap`, `clubSlotMap`, `dateSlotEventsMap`, `clubBudgetMap`, `blackoutMap`, `venueEquipmentSetMap`) to validate proposals across **7 hard constraints** and **4 soft optimization advisories**:
- **Hard Constraints (HTTP `409 Conflict`):** Venue double-booking, room capacity overflow, missing AV/computing equipment, academic exam blackout dates, same-club concurrent conflict, club term budget cap (`₹50,000`), and ADA accessibility requirements.
- **Soft Warnings:** Audience demographic overlap / cannibalization, quiet-zone acoustic mismatches, reading-day cautions, space underutilization (`< 25%`), and campus-wide peak congestion.

### 2. Attendance Predictor & Smart Slot Recommender
- **Attendance Forecast:** Computes bounded headcount predictions (`minEstimate`–`maxEstimate`) based on time-slot desirability, category engagement, day-of-week patterns, refreshments boost, competing event cannibalization, and venue ceiling.
- **Slot Recommender:** Searches ±3 days across all campus venues and time blocks, filters out hard CSP violations, and ranks the top 5 optimal alternatives by room fit (`55%–90%` sweet spot), preference affinity, and zero soft warnings.
- **Automated Approval Workflow:** Dynamically routes events across INR financial tiers (Auto-Approved `< ₹10,000`, Faculty Advisor `₹10,000 – ₹25,000`, Dean Approval `> ₹25,000`), plus Student Activities Office (SAO), Campus Safety (`>= 200` attendees or outdoor staging), AV Production (`livestream` / `audio` / `stage`), and Dean Mediation.

### 3. Security, Performance & Accessibility
- **Security (`src/middleware/security.js`):** Strict Helmet Content Security Policy (`default-src 'self'`, zero inline scripts/styles), Express rate limiting (`300 req / 15 min`), `64kb` body cap, strict schema validation, HTML tag/XSS sanitization, CSV formula-injection neutralization, and non-root `node` user in Docker.
- **Efficiency:** Gzip compression (`compression`), ETag + `1d` static caching, zero external database dependencies, and minimal npm footprint (`express`, `helmet`, `compression`, `express-rate-limit`).
- **WCAG 2.1 AA Accessibility:** Semantic HTML5 landmarks (`header`, `nav`, `main`, `footer`), skip-to-content link, keyboard-navigable ARIA `tablist` (`ArrowLeft`/`ArrowRight`/`Home`/`End`), `aria-live="polite"` inspector & status toasts, explicit `<label>`/`<fieldset>` associations, `:focus-visible` yellow outlines, and high-contrast charcoal/yellow dark theme.

---

## Project Structure

```text
campussync/
├── src/
│   ├── server.js               # Express app factory, static caching, centralized error handler, SIGTERM/SIGINT shutdown
│   ├── routes/
│   │   └── events.js           # REST API endpoints + RFC-4180 CSV export + reset
│   ├── engine/
│   │   └── scheduler.js        # Pure CSP engine, O(1) indexing, predictor, recommender, workflow generator
│   ├── data/
│   │   └── campusData.js       # Venues, time slots, audience pools, blackouts, clubs, seed events
│   └── middleware/
│       └── security.js         # Helmet CSP, rate limiter, payload validator & XSS sanitizer
├── public/
│   ├── index.html              # Semantic HTML5 + WCAG 2.1 AA dashboard
│   ├── styles.css              # High-contrast charcoal/yellow dark UI
│   └── app.js                  # XSS-safe DOM controller & keyboard-accessible tabs
├── tests/
│   ├── scheduler.test.js       # Unit tests for CSP engine, scoring, recommender, and workflow router
│   └── api.test.js             # Integration tests for Express API, status codes, validation, and headers
├── Dockerfile                  # node:20-alpine, non-root user, port 8080
├── .dockerignore
├── .gitignore
├── package.json
└── README.md
```

---

## REST API Reference

| Method | Endpoint | Description | Status Codes |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Cloud Run liveness & readiness probe | `200` |
| `GET` | `/api/metadata` | Venues, slots, audiences, clubs, blackouts, policies | `200` |
| `GET` | `/api/events` | Scheduled events (optional `?date=`, `?venueId=`, `?clubId=`) & analytics | `200` |
| `POST` | `/api/events/analyze` | Non-mutating CSP check, prediction, recommendations & workflow | `200`, `400` |
| `POST` | `/api/events` | Schedule event (persists in memory if hard constraints pass) | `201`, `400`, `409` |
| `DELETE` | `/api/events/:id` | Remove scheduled event and free resource lock | `200`, `404` |
| `POST` | `/api/events/reset` | Restore default seed dataset | `200` |
| `GET` | `/api/events/export` | Download schedule as CSV (formula-injection safe) | `200` |

---

## Local Development & Testing

```bash
# Install dependencies
npm install

# Run all unit & API integration tests (node:test)
npm test

# Start the server on http://localhost:8080
npm start
```

---

## Google Cloud Run Deployment

CampusSync binds to `0.0.0.0` on `process.env.PORT || 8080`, handles `SIGTERM`/`SIGINT` gracefully, and runs as a non-root user in `node:20-alpine`.

```bash
gcloud run deploy campussync \
  --source . \
  --platform managed \
  --region us-central1 \
  --allow-unauthenticated \
  --port 8080
```
