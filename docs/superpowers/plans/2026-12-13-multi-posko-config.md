# Multi Posko Configuration Implementation Plan

> **For agentic workers:** Executed inline in the shared workspace. Preserve all pre-existing working-tree edits. Do not use a subagent or commit because `.git` is read-only in this environment.

**Goal:** Deliver independent Nataru, Lebaran, and regular/custom posko configurations with date-driven Renop/capacity and one atomic save per configuration.

**Architecture:** Store per-posko profile documents in `posko_configs/{poskoId}` and a plan header plus date-keyed child documents in `posko_plans/{poskoId}/days/{dateKey}`. Save the profile, header, and 7–45 day rows in one Firestore batch. Keep `history`, `daily`, legacy `plans`, and global-only settings separate; read legacy data as a compatibility fallback until an admin migrates and reviews each configuration.

**Tech Stack:** React 19, TypeScript, Firebase Firestore Web SDK, Firestore Security Rules, Vite/Vercel static hosting.

**Spec:** `docs/superpowers/specs/2026-12-13-multi-posko-config-design.md`

## Global Constraints

- Never delete or overwrite existing `history`, `daily`, or legacy `plans` during rollout.
- Only `adm` can write posko configuration or Renop; viewers can read.
- A single submit must write profile and plan atomically with a stable shared `poskoId`.
- Store an explicit date with every Renop/capacity row; do not rely on positional alignment.
- Do not synthesize missing plans from another season/year.
- Do not publish Firestore rules or deploy Vercel from this workspace.
- Do not add or run a test suite unless the user asks; perform TypeScript and production-build checks.

---

### Task 1: Define posko and dated-plan contracts

**Files:**
- Modify: `src/types.ts`
- Modify: `src/constants/initialData.ts`

**Interfaces:**
- Add `PoskoConfig` with `id`, `type: 'nataru' | 'lebaran' | 'regular'`, `year`, `title`, `startDate`, `durationDays`, optional `anchorDate`, three fixed `phaseNLabel` / `phaseNDays` pairs, and `schemaVersion:1`.
- Add `PlannedDay` with `date`, `regular`, `additional`, and `capacity` numeric fields.
- Extend `OperatingPlan` with optional `days: PlannedDay[]` while retaining legacy arrays.
- Add a pure `resolvePoskoConfigRecord(config, settings?)` converter that derives chart dates, H labels, period ranges, and defaults from one config without writing data.

- [x] Add the new interfaces while retaining existing public types and legacy fields.
- [x] Resolve Lebaran H labels from `anchorDate`; resolve each row date as `startDate + index`.
- [x] Reject a config whose phase lengths do not sum to duration or whose date span is invalid.
- [x] Keep `resolvePoskoConfig(settings, year)` unchanged as a fallback during migration.

**Deliverable:** typed, pure config conversion with legacy code still compiling.

### Task 2: Add Firestore subscriptions and atomic save

**Files:**
- Modify: `src/services/firestoreService.ts`

**Interfaces:**
- `subscribePoskoConfigs(onData: (configs: Record<string, PoskoConfig>) => void): () => void`
- `subscribePoskoPlan(poskoId: string, onData: (days: PlannedDay[]) => void): () => void`
- `savePoskoConfiguration(config: PoskoConfig, days: PlannedDay[]): Promise<void>`
- Keep `subscribePlans` able to parse both legacy arrays and new `days` entries.

- [x] Normalize Firestore config documents and ignore malformed documents without crashing the listener.
- [x] Validate ID, type/year, duration 7–45, date keys, fixed phase-field sums, exact day count, nonnegative integers, and unique dates before writes.
- [x] Derive `k`, `rg`, `tb`, `capacity` from dated day entries for current chart consumers.
- [x] Use one `writeBatch` to write `posko_configs/{id}`, `posko_plans/{id}`, and each `posko_plans/{id}/days/{dateKey}` document with server timestamps and `updatedBy` (maximum 47 writes).
- [x] Keep `saveRenopPlan` and existing readers available for fallback; do not migrate or delete data automatically.
- [x] Replace generic permission errors for the new save with an actionable message naming the config/plan path and directing the admin to check active rules and `users/{uid}.role`.

**Deliverable:** configs and plans cannot be half-saved, and old documents remain readable.

### Task 3: Rebuild Master Data into integrated posko editors

**Files:**
- Modify: `src/components/MasterDataView.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Pass `poskoConfigs` to Master Data from the App subscription.
- Master Data emits one `savePoskoConfiguration(config, days)` per editor submit.

- [x] Add three configuration cards: Nataru, Lebaran, Regular/Custom; allow multiple custom events using stable generated IDs.
- [x] Each card opens an editor for period/year, title, start date, duration, event anchor where required, phase lengths/labels, and Renop rows.
- [x] Generate all row dates from start date; recompute total as regular plus additional; leave missing numeric values blank.
- [x] Show a review summary and block save on missing values or phase/duration mismatch.
- [x] Replace separate profile/date/plan save controls with one save per editor.
- [x] Keep settings for growth and seats per train in a separate Global Settings area; do not write per-posko fields into `settings/main`.
- [x] For legacy docs, present a non-destructive “Review/import legacy plan” path and show which values are inferred; never guess missing profile fields.

**Deliverable:** a non-technical admin can configure one posko end-to-end from one form and one save button.

### Task 4: Make all views consume the selected configuration

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/components/DashboardView.tsx`
- Modify: `src/components/RekapView.tsx`
- Modify: `src/components/InputHarianView.tsx`
- Modify: `src/constants/initialData.ts`

**Interfaces:**
- App owns `selectedPoskoId` and resolves a selected config with legacy fallback.
- Dashboard, Rekap, and Input receive the same resolved `PoskoConfig` context; date-based daily actuals remain in `daily`.

- [x] Subscribe to `posko_configs` and choose the requested config by stable ID, with no silent cross-year plan fallback.
- [x] Dashboard derives its range, phase bands, labels, plan bars, and capacity line from that same config and dated plan.
- [x] Rekap uses selected config dates and period boundaries while retaining existing actual data.
- [x] Input defaults to a date inside the selected range but continues saving actuals by calendar date to `daily`.
- [x] If a config or plan is missing, show an explicit unconfigured state and hide its plan series instead of drawing zeros as saved plans.
- [x] Verify the Lebaran example maps 6 Mar–8 Apr 2026 (34 days), H1 21 Mar, phases 7/18/9, to H-15…H+17.

**Deliverable:** all views agree on one selected posko configuration and its actual date span.

### Task 5: Align rules and manual deployment guide

**Files:**
- Modify: `firestore.rules`
- Modify: `security_spec.md`
- Create: `docs/FIREBASE_AND_VERCEL_RELEASE.md`

- [x] Allow authenticated viewers to read `posko_configs` and `posko_plans`; restrict writes to `adm`.
- [x] Validate exact fields, supported types/IDs, fixed phase-field sum, date formats and date range, numeric bounds, schema version, `updatedBy`, and server timestamps for config, header, and each child day document.
- [x] Allow plan IDs `nataru_YYYY`, `lebaran_YYYY`, and `regular_{stableId}` without broad wildcard access.
- [x] Document role check at the exact Firebase UID document and remind operators that role string is `adm`.
- [x] Provide full-file Firebase Console steps: select project `gen-lang-client-0392641044`, select database `ai-studio-poskoangkutannat-8767d381-c76f-48a5-a410-9c0857f6e293`, open Firestore Rules, replace the complete rules file, review, Publish, then retry save.
- [x] State explicitly that Vercel deploy publishes only the web build; Firebase rules publish is a separate manual action.
- [x] Add a release checklist to compare app schema version and rules version before asking an admin to enter data.

**Deliverable:** complete local rules and a copy/paste release guide that prevents confusing Vercel deployment with Firebase rules publication.

### Task 6: Static verification and handoff

**Files:** all changed application files and deployment guide.

- [x] Run `npm run lint`.
- [x] Run `npm run build`.
- [x] Run `git diff --check`.
- [x] Review that pre-existing work was preserved and no Firebase/Vercel deployment was attempted.
- [x] Handoff the exact Firebase rules file and release guide for manual publication; live Firebase verification remains pending publication.

**Deliverable:** application builds locally and the user has precise, separate Firebase and Vercel release steps.
