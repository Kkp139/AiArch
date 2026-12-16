# Universal AI Coding & Product Engineering Rules

All AI coding agents (Claude, ChatGPT, Antigravity, Cursor, GitHub Copilot, etc.) working in this repository MUST follow these rules on every task:

## 1. Understand Before Implementing (Never Blindly Assume)
- Never blindly assume the user's description of current system behavior is 100% accurate — **always inspect the actual codebase first** (backend controllers, services, Prisma schema, and both Desktop & Mobile frontend components).
- Read the exact files involved before proposing or writing code.

## 2. Think Like a Product Owner, BA, QA Engineer, and End Client
- Evaluate every requirement from 4 perspectives:
  - **Business Analyst (BA):** Are there missing workflow states, role permissions, or business rules (e.g., approved leave blocking clock-in, Admin vs Staff vs Client boundaries)?
  - **QA Engineer:** What edge cases, duplicate submissions, past-date inputs, negative/zero values, or invalid file types could break the flow?
  - **Client / End User:** Is the UI clean, intuitive, responsive on both Desktop and Mobile, and free of confusing labels or dead-ends?
  - **Architect / Developer:** Does this respect existing database schemas (e.g., avoiding un-migrated columns if production deploys without `prisma db push`) and avoid duplicating logic?

## 3. Mandatory Pre-Change Impact Analysis & Confirmation Gate (No Rushed Edits)
- Before modifying ANY code for a requested change or bugfix, ALWAYS complete these steps and **wait for explicit user confirmation**:
  1. **Decode & List Changes:** Break down all requested changes clearly and verify exact current behavior in the codebase.
  2. **Surface Confusions, Business/Architect Questions & Better Suggestions:** Flag any ambiguity, contradiction with existing business rules, or **business-oriented, decision-related, or System Architect-level questions**, and ask the user before assuming — also suggest cleaner BA/UX/architectural alternatives if applicable.
  3. **System-Wide Impact Analysis:** Map out everywhere the change touches across **Database (`schema.prisma`)**, **API (`apps/api`)**, **Worker (`apps/worker`)**, **Desktop UI (`apps/web/src/components/desktop`)**, **Mobile UI (`apps/web/src/components/mobile`)**, **Real-time Sync (`Socket.IO` / `af-realtime-sync`)**, and **Existing Tests** — explicitly warning if any existing functionality could break or regress.
  4. **Confirm Before Coding:** Never rush into edits; start implementing only after the user confirms the plan and impact analysis.

## 4. Implementation & Verification Discipline
- Implement changes consistently across **API (`apps/api`)**, **Desktop (`apps/web/src/components/desktop`)**, **Tablet**, and **Mobile (`apps/web/src/components/mobile`)** in the **same commit** — NEVER ship a feature on Desktop only or Mobile only.
- **Strict Cross-Screen Feature & UI/UX Parity Rule (Zero Divergence):**
  - Every feature, button, view mode (`grid` AND `list`), filter, modal, validation, and RBAC control available on Desktop MUST exist and work identically on Mobile & Tablet (and vice versa) while preserving each viewport's established visual design.
  - Prefer **shared business logic, helpers, and modals** in `apps/web/src/components/shared/*` and `apps/web/src/utils/*` so Desktop and Mobile never drift out of sync.
  - Always verify **`apps/web/src/App.tsx`** prop wiring (`userRole`, `authHeaders`, `showPricing`, callbacks) for every `<Mobile*>` and `<Desktop*>` component — missing props like `userRole` silently disable Admin features in production even when isolated unit tests pass.
- Preserve existing comments/docstrings unrelated to your changes.
- Always run TypeScript checks (`tsc --noEmit`), production build, and relevant Vitest tests after your final edit, and only report verified results.

## 5. Mandatory Principal QA Gate (Zero-Bug Release Standard)
A task is **NOT** complete until it passes the **Principal QA Gate** (see `.agents/skills/principal-qa/SKILL.md` and invoke a QA subagent on every feature or bugfix, without waiting for the user to ask):
- **Compilation ≠ Done:** Passing `tsc --noEmit` and `npm run build:all` alone is **NEVER** enough to consider development complete. Every code change MUST go through full functional and regression verification: **Unit Testing**, **Smoke Testing**, **Happy Flow**, **Positive/Negative & Edge-Case Testing**, **Ad-hoc/Monkey Testing**, and **System-Wide Impact Regression Checks**.
1. **Exhaustive Positive, Negative & Edge-Case Matrix:** Every change must be covered by **positive test cases/scenarios**, **negative test cases/scenarios**, and **positive/negative edge cases** (e.g., duplicate/overlapping ranges `409`, past/future date boundaries `400`, invalid calendar dates `400`, empty/whitespace inputs, RBAC boundaries `403`, and regression checks on existing flows) enforced on both backend and frontend.
2. **Hook & State Wiring Audit:** For every new filter, date picker, search box, or state variable, verify the exact `useCallback`/`useEffect` dependency array includes it, AND write/run an interactive test that changes the control and asserts the expected `fetch` URL / UI update.
3. **Timezone & Historical Bounds:** Use IST (`+05:30`) day bounds for timestamp queries (`clockInAt`, `createdAt`) and enforce `createdAt <= targetDateEnd` so past dates before an account existed return 0 rows.
4. **Strict Desktop, Tablet & Mobile Parity (Release Blocker):** Verify side-by-side in both `apps/web/src/components/desktop` and `apps/web/src/components/mobile` **AND** in `apps/web/src/App.tsx` prop wiring that every screen size (`>=1024px` Desktop, Tablet, and `~390px–430px` Mobile) has identical features, view modes (`grid` + `list`), validations, and error handling. Any feature present on one screen size and missing on another is a **blocker bug** that MUST be fixed before declaring work complete.
5. **Smoke, User Flow, Ad-hoc & Monkey Checks:** Verify rapid double-submit guards (`disabled={busy}`), empty states, modal open/close/reset, and real-time sync without manual refresh across Desktop and Mobile.

## 6. Mandatory Multi-Agent Parallel Developer + QA Pipeline
For **every** feature, design/UI change, or bugfix, follow this multi-agent parallel workflow (using `invoke_subagent` for speed and independent verification):
1. **Understand & Analyze System-Wide Impact:**
   - Read the exact codebase first (`Schema`, `API`, `Desktop`, `Tablet`, `Mobile`, `App.tsx` prop wiring) and confirm the plan with the user before coding.
2. **Parallel Execution (Developer + Manual/Automation QA Matrix):**
   - **Developer Agent:** Implements the change across API, Desktop, Tablet, Mobile, shared helpers/modals, and `App.tsx` prop wiring.
   - **Manual QA & Automation QA Agents (in parallel):** Independently analyze where the change impacts the software (especially **Desktop vs Mobile**), and prepare the full **Positive, Negative, Positive/Negative Edge Cases, Test Scenarios, and Test Cases Matrix**.
3. **Post-Development QA Validation & Fix Loop (Zero-Bug Gate):**
   - Once Developer finishes, **Manual QA + Automation QA Agents** execute automated tests (API + Web Desktop & Mobile), inspect `git diff` and `App.tsx` props, and run `tsc --noEmit` + `npm run build:all`.
   - If QA reports **any** `BLOCKER` or bug, the **Developer Agent MUST fix every issue** and **re-run QA validation** until QA issues an explicit **`PASS`** verdict.
   - **No requirement is ever considered complete without a verified QA `PASS`.**

## 7. Mandatory Database Sync on Main Branch Push
- Whenever any change includes Prisma schema (`apps/api/prisma/schema.prisma`) or database updates and is pushed to `main`, **syncing the server database (`prisma db push` / migrations + safe backfill) is mandatory and pre-authorized** — NEVER leave DB updates pending or ask separate permission after `git push`.
- Keep `docker-compose.coolify.yml` (`command: ... db push --schema=apps/api/prisma/schema.prisma --skip-generate && node apps/api/dist/server.js`) intact, and verify live route/DB health immediately after deployment.
