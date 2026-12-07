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

## 3. Clarify & Align Before Editing
- When a request has multiple changes, ambiguities, or potential new validations/business rules:
  1. **List out** all requested changes clearly.
  2. **Report what you actually observed** in the codebase (gaps, existing behavior, discrepancies).
  3. **Propose** any additional BA/QA validations as a clear list for the user to approve or skip — do **not** silently add unapproved business rules.
  4. **Ask clarifying questions** on any confusion and wait for confirmation before modifying code.

## 4. Implementation & Verification Discipline
- Implement changes consistently across **API (`apps/api`)**, **Desktop (`apps/web/src/components/desktop`)**, and **Mobile (`apps/web/src/components/mobile`)**.
- Preserve existing comments/docstrings unrelated to your changes.
- Always run TypeScript checks (`tsc --noEmit`), production build, and relevant Vitest tests after your final edit, and only report verified results.

## 5. Mandatory Principal QA Gate (Zero-Bug Release Standard)
A task is **NOT** complete until it passes the **Principal QA Gate** (see `.agents/skills/principal-qa/SKILL.md` and invoke the `principal-qa` subagent on any multi-file feature or bugfix):
1. **Hook & State Wiring Audit:** For every new filter, date picker, search box, or state variable, verify the exact `useCallback`/`useEffect` dependency array includes it, AND write/run an interactive test that changes the control and asserts the expected `fetch` URL / UI update.
2. **Timezone & Historical Bounds:** Use IST (`+05:30`) day bounds for timestamp queries (`clockInAt`, `createdAt`) and enforce `createdAt <= targetDateEnd` so past dates before an account existed return 0 rows.
3. **Negative, Boundary & Overlap Matrix:** Test and enforce backend + frontend guards for: duplicate/overlapping ranges (`409`), past/future date boundaries (`400`), invalid calendar dates (`400`), empty/whitespace inputs, and RBAC role boundaries (`403`).
4. **Desktop & Mobile Parity:** Verify side-by-side that `apps/web/src/components/desktop` and `apps/web/src/components/mobile` have identical features, validations, and error handling.
5. **Smoke, User Flow, Ad-hoc & Monkey Checks:** Verify rapid double-submit guards (`disabled={busy}`), empty states, modal open/close/reset, and real-time sync without manual refresh.
