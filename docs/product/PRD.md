# PRD — Internal IT / HR / Admin Helpdesk (clone of helpdesk.digit88.com)

Date: 2026-12-23 · Author: Shubhankar Mitra

## 1. Goal
Give employees one place to raise IT, DevOps, HR and Admin requests in plain language. An AI assistant drafts the request and routes it to the correct team. The employee can follow each step until the request is resolved.

## 2. Users and roles
| Role | What they do |
|---|---|
| Requester (employee) | Raises, edits, withdraws, comments on own tickets |
| Approver (manager) | Approves or rejects requests that need approval (for example hardware) |
| Resolver (team agent) | Picks up tickets from a group queue, works on them, resolves |
| Resolver group | IT Help Desk, DevOps, HR, Admin |
| Admin | Manages categories, groups, users, routing rules (separate "Admin access" login) |

## 3. Observed flow (as-is)

### 3.1 Login (`/login`)
- Split screen: left side marketing text ("IT, HR, and Admin support — in one place"), right side sign-in card.
- "Continue with Google" — SSO, restricted to the company Google domain.
- "Admin access" link — separate admin login.
- Footer: "Internal use only".

### 3.2 Home — My requests (`/`)
- Greeting by time of day: "Good morning, <first name>".
- AI hero card: one text input ("e.g. My laptop won't connect to the office Wi-Fi…") + "Draft my request →".
- Three stat cards: Waiting on approval · Being worked on · Resolved.
- Filters: Status, Category, Priority (dropdowns).
- Ticket list rows: title, ID (TN-000028), short state text ("With IT Help Desk, awaiting resolver"), priority badge, status badge.
- Pagination: "Showing 1–1 of 1", Prev / Page N / Next.
- Left sidebar: "+ New request" button, "My Tickets" with count, notification bell, user avatar + name.
- Floating assistant button (bottom right).

### 3.3 New request (`/tickets/new`)
- Option A — "Draft with AI": one free-text input. AI fills category, sub-category, title, description, priority.
- Option B — manual form:
  - Category (tiles, required): Hardware Request, Software / License Request, System / Tool Access, VPN / Network, IT Troubleshoot, Account / Password, Other.
  - Sub-category (chips, required, depends on category). Example for Hardware: Headset, Keyboard / Mouse, Laptop, Monitor, Other Peripheral.
  - Title (required).
  - Description "in your own words" (required).
  - Priority: Low / Medium (default) / High / Critical.
  - Category-specific fields. Hardware: Item name (max 120), Justification (required, max 9900), Urgency (Standard / Expedited).
  - Attachments: optional, drag and drop, max 25 MB per file, max 10 files per ticket. PDF, images, Office docs, txt, csv, zip, .exe, .dll.
  - Notice when approval is needed: "this request goes to your manager for a quick approval first".
  - Buttons: Discard changes · Submit request →.

### 3.4 Ticket detail (`/tickets/:id`)
- Header: ID, status badge, priority badge, title, Back link.
- Progress stepper: Submitted → With <Approver> → <Group> works on it → Done.
- Metadata grid: Category, Sub-category, Requester, Approver, Assignee ("Waiting to be picked up"), Group, Created, Updated (IST time stamps).
- Description, Additional details (category fields).
- Attachments section with upload.
- Activity:
  - Comment box, max 5000 chars, visibility Public / Internal (resolver only).
  - Audit timeline: created, edited (shows field diff, e.g. "Description: 375 chars → 440 chars"), approved, routed to group — each with actor and time.
- Actions panel: Edit, Withdraw request.

### 3.5 Helpdesk Assistant (chat panel)
- Floating panel with new chat, expand, close.
- Scope: look up the user's tickets and help raise new ones. It refuses out-of-scope questions.
- Note: "Conversations are saved and may be reviewed by IT support."

### 3.6 Category catalog (verified in the UI)
| Category | Sub-categories | Extra fields | Approval notice |
|---|---|---|---|
| Hardware Request | Headset, Keyboard / Mouse, Laptop, Monitor, Other Peripheral | Item name (max 120), Justification* (max 9900), Urgency* (Standard / Expedited) | Yes |
| Software / License Request | License Renewal, New Software License, Plugin / Extension, SaaS Subscription | Software / SaaS (max 120), License type (Personal / Team / Floating), Why do you need it?* (max 9900) | Yes |
| System / Tool Access | Cloud Access, GitHub / GitLab, Internal Tooling, Production DB, VPN Profile | System / Tool (max 120), Access level (Read-only / Read/Write / Admin), Justification* | Yes |
| VPN / Network | Bandwidth, Connectivity, VPN Disconnect Issue, VPN Setup, WiFi | None | No notice shown |
| IT Troubleshoot | Crash / BSOD, Driver Issue, Email Client, Laptop Slow, Peripherals | None | No notice shown |
| Account / Password | Account Locked, MFA / 2FA, Password Reset, SSO Issue | None | No notice shown |
| Other | None | None | No notice shown |

**Routing (decided when building C1):** the first six categories go to the IT Help Desk group; "Other" goes to HR. Approval applies to Hardware, Software / License and System / Tool Access only. Each category and sub-category has a stable `key` slug used by the API and by tickets; names can change.

Rules seen: sub-category is required except for "Other". Approval applies to the first three categories (resource requests). Break/fix categories go straight to the resolver team (inferred from the missing notice).

### 3.7 Status and filter values (verified)
- Status filter: Any, Waiting for approval, Needs changes, Approved, Pending Assignment, Assigned, Being worked on, Resolved, Done, Withdrawn.
- Category filter: all 7 categories. Priority filter: Low / Medium / High / Critical.
- Home stat cards map to: Waiting on approval, Being worked on, Resolved.

### 3.8 Edit ticket (modal, verified)
- Rule: "You can edit while the request is Waiting for approval, Pending Assignment or Needs changes. Once someone starts work on it, editing closes."
- Editable: Title, Description, category extra fields (for Hardware: Item name, Justification, Urgency).
- Not editable: Category, Sub-category, Priority (not shown in the modal).
- Buttons: Cancel, Save changes. Each save writes an audit event with a field diff.
- "Needs changes" is a status where the approver sends the ticket back to the requester.

### 3.9 Notifications and user menu (verified)
- Bell (bottom left) opens a popup list. Example item: "TN-000028 approved" with a relative time ("146 ago"). A red dot shows unread items.
- Click on avatar opens a menu with the user's email and Logout.
- Sidebar "My Tickets" shows a count badge.

### 3.10 Assistant behaviour (verified from saved chat)
- Can look up a ticket by number (for example "TN-000028") and show its details.
- Refuses questions outside its scope (for example how notifications work) and points to docs or the IT admin.
- Chat panel has: new chat, expand, close. Footer: "Conversations are saved and may be reviewed by IT support."
- Known defect to avoid in the clone: when asked "What are my open tickets", it answered that the user has no open tickets, while TN-000028 was open. The list lookup must use the same data as the home page.

### 3.11 Flows not tested (write actions, not run on a live system)
- "Draft with AI" result and review step.
- Submit request, Withdraw request, Post comment (public / internal), file upload.
- Approver, resolver and admin screens (need other accounts; admin uses a separate login).
These are defined from the visible text only. Confirm them with the owner of the Helpdesk before build.

## 4. Ticket lifecycle (state machine)
```
Waiting for approval → Approved → Pending Assignment → Assigned → Being worked on → Resolved → Done
        │  ↑                                                                   
        │  └── Needs changes (approver returns it; requester edits and resubmits)
        └→ (Rejected: assumed, not seen in UI)
Open states → Withdrawn (by requester)
```
- Status names above are the exact values in the site's Status filter.
- **Events (built in C4):** `approve`, `reject` (reason required), `request_changes` (reason required), `resubmit`, `assign` (pick up), `reassign` (lead only), `start`, `resolve` (from Assigned or Being worked on), `close` (the requester confirms a Resolved ticket), `withdraw` (the requester, from any open status).
- `approve` moves the ticket straight to Pending Assignment but keeps two history lines ("approved", then "routed to the resolver group"), as the reference site shows. No ticket rests in `APPROVED`.
- **Who approves (built in C5):** the requester's manager. If the requester has no usable manager (none, inactive, or without the approver role), the lead of the category's resolver group approves instead. If that would be the requester themself, or the group has no active lead, the request is refused with a clear message ("Ask an admin to set your manager"). The history records which of the two approved.
- **Deciding (built in D1):** the chosen approver sees a list of the requests that wait for them (longest first) and can approve, reject or ask for changes. Reject and ask-for-changes need a reason. Approve sends the request to its group at once. Nobody else can decide: the requester may not decide their own request, and an admin may only look.
- Errors, in this order: 404 (cannot see the ticket), 409 `INVALID_STATE` (event not valid in this status), 403 (not allowed), 400 (reason or new assignee wrong). A change made from an out-of-date page gets 409 `VERSION_CONFLICT`.
- Approval is needed for Hardware, Software / License and System / Tool Access. Other categories go straight to Pending Assignment (inferred).
- Routing: category → resolver group (IT Help Desk, DevOps, HR, Admin).

## 5. Functional requirements (MVP)
| # | Requirement |
|---|---|
| F1 | Google SSO with domain restriction. Separate admin login. |
| F2 | Role-based access: requester, approver, resolver, admin. |
| F3 | Ticket CRUD with ID format `TN-000001`. Edit and withdraw by requester while not resolved. |
| F4 | Category → sub-category → dynamic extra fields, configured by admin. |
| F5 | AI drafting: free text → structured ticket (category, sub-category, title, description, priority, extra fields). User reviews before submit. |
| F6 | Manager approval step per category rule. Approver = reporting manager. |
| F7 | Auto routing to resolver group per category rule. |
| F8 | Group queue for resolvers, pick up / assign, status changes. |
| F9 | Comments with Public / Internal visibility. |
| F10 | Full audit log with field diffs. |
| F11 | Attachments: 25 MB per file, 10 per ticket, virus scan. |
| F12 | Home dashboard: stats, filters, pagination. |
| F13 | Assistant chat: ticket lookup and ticket creation, scoped, conversations stored. |
| F14 | In-app notifications (bell) + email on status change. |

## 6. Non-functional requirements
- Time zone: show local time (current site uses IST).
- Security: SSO only, RBAC on every API, internal comments never sent to requester, file type and size check server-side.
- Audit: no hard delete of tickets or logs.
- Performance: list page < 1 s for 10k tickets.
- Accessibility: keyboard navigation, WCAG AA contrast.

## 7. Suggested tech stack
- Frontend: Next.js + React + Tailwind.
- Backend: Next.js API routes or NestJS; PostgreSQL (Prisma); S3-compatible storage for files.
- Auth: Google OAuth (NextAuth / Auth.js) with `hd` domain check.
- AI: Claude API (`claude-sonnet-5-5`) with tool use for structured ticket drafting and ticket lookup.
- Email: SMTP or Google Workspace API.

## 8. Data model (core)
- `User(id, email, name, role, manager_id, group_id)`
- `Category(id, name, group_id, needs_approval, extra_fields_schema)`
- `SubCategory(id, category_id, name)`
- `Ticket(id, code, title, description, priority, status, category_id, sub_category_id, requester_id, approver_id, assignee_id, group_id, extra_fields JSON, created_at, updated_at)`
- `Comment(id, ticket_id, author_id, body, visibility, created_at)`
- `Attachment(id, ticket_id, file_key, name, size, mime)`
- `AuditEvent(id, ticket_id, actor_id, type, from_status, to_status, diff JSON, created_at)`
- `Notification(id, user_id, ticket_id, type, read_at)`
- `ChatSession / ChatMessage`

## 9. Not observed (need access to confirm)
- Approver view, resolver queue view, admin console.
- Sub-categories and extra fields for categories other than Hardware.
- Notification content and email templates.

## 10. Extra features (meaningful additions)

### High value
1. **SLA timers and escalation** — target response/resolve time per priority. Show countdown on the ticket. Escalate to group lead on breach.
2. **AI self-service before ticket** — assistant suggests fixes from a knowledge base (for example Wi-Fi or VPN steps). The ticket is created only if the fix does not work. This reduces ticket volume.
3. **Knowledge base** — articles linked to categories. Resolvers turn a resolved ticket into an article in one click.
4. **Duplicate and similar ticket detection** — on draft, show open tickets with the same issue (for example office-wide network outage) and let the user "+1" it.
5. **Slack / Google Chat integration** — raise tickets, get updates, and approve from chat. Managers approve with one button.
6. **CSAT after resolve** — 1–5 rating + comment. Reopen within 7 days if the issue returns.

### Resolver and admin productivity
7. **AI summary and suggested reply** for resolvers, based on ticket history and similar resolved tickets.
8. **Canned responses and macros** (reply + status change in one action).
9. **Asset management link** — link tickets to the employee's laptop/asset (model, warranty, age). Useful for hardware replacement decisions.
10. **Reports dashboard** — volume by category, mean time to resolve, SLA breach rate, backlog per group.
11. **Bulk actions and saved views** for resolvers.

### Employee experience
12. **Onboarding / offboarding workflows** — one request creates linked child tickets for IT, HR and Admin (laptop, accounts, access card).
13. **Service catalog with pre-approved items** — standard items skip approval.
14. **Request on behalf of others** and **CC / watchers**.
15. **Status page** for known outages (VPN down, email delay) shown on the home page.
16. **Auto close reminders** — "waiting on requester" tickets get reminders, then auto close after N days.
17. **Mobile-friendly PWA with push notifications.**

---

## 11. Design system (extracted from the live site)

Reference screenshots are in `docs/reference/` (01-home, 02-ticket-detail, 03-new-request). The site uses shadcn/ui style tokens (HSL values). Use your own logo and product name in the clone.

### 11.1 Color tokens (`:root`, HSL)
| Token | Value | Use |
|---|---|---|
| `--background` / `--brand-bg` | 48 100% 99% | Page background (cream) |
| `--foreground` | 192 42% 5% | Main text |
| `--card`, `--popover` | 0 0% 100% | Cards, popups |
| `--primary`, `--ring`, `--brand-cta` | 16 100% 55% | Orange CTA, focus ring |
| `--orange-deep` | 14 97% 41% | Ticket IDs, small labels |
| `--secondary`, `--muted`, `--accent` | 40 30% 96% | Soft surfaces |
| `--muted-foreground` | 189 7% 39% | Secondary text |
| `--border`, `--input` | 36 8% 88% | Borders |
| `--destructive` | 0 85% 58% | Danger |
| `--sidebar` | 193 28% 29% | Left sidebar (dark teal) |
| `--brand-topbar`, `--drawer` | 165 56% 8% | Login left panel, drawer |
| `--brand-topbar-foreground` | 170 18% 88% | Text on dark panels |
| `--hero-surface` / `--hero-border` | 36 8% 88% / 40 10% 83% | AI hero card |
| `--pill-purple` | 255 99% 68% | Being worked on icon |
| `--pill-green` | 150 78% 39% | Resolved, Low |
| `--pill-red` | 0 85% 58% | High / Critical |
| `--pill-yellow` | 46 96% 53% | Pending, Medium |
| `--radius` | 0.75rem | Base radius |

Badges: text in the pill color, background at 15% opacity, full round, 11px, weight 600, padding 2px 10px.

### 11.2 Typography
- Headings: **Red Hat Display** 700 (page title 25px, letter-spacing -0.5px).
- Body and UI: **Red Hat Text** 400/500/600/700 (buttons 14px / 500).
- Labels and IDs: **Red Hat Mono** 400, 11.5px, uppercase, letter-spacing 1.6px (for example "FASTEST WAY TO GET HELP"). Ticket IDs and stat numbers also use mono.
- Fonts: all free on Google Fonts.

### 11.3 Layout and components
- Left sidebar 200px wide: logo, orange "+ New request" button, nav ("My Tickets" with count badge), bell and user at the bottom.
- Content: home page full width; form page about 650px wide; ticket page about 870px wide plus 240px actions column.
- Floating assistant button: 56px round, orange, 32px from the corner. Chat panel: 400px wide.
- Components to build: Button, Badge/Pill, Category tile, Chip, Input, Textarea, Select, Stat card, Filter bar, Ticket row, Pagination, Stepper, Metadata grid, Timeline item, Modal, Popover (bell, user menu), Chat panel, File dropzone, Toast.
- Buttons: radius 10px, padding 8px 16px. Disabled CTA uses a lighter orange.

### 11.4 Build rules
- Tailwind theme reads the tokens above. Add `dark` tokens later.
- Use shadcn/ui + Lucide icons.
- Storybook for each component and state.
- Playwright visual tests compare each page with `docs/reference/` at 1568×769 and 390×844. Allow a small difference (for example 2%).

## 12. Product direction: replicate the flow, improve the function

The clone must keep every screen and rule in sections 3 to 6. It adds the improvements below. Items marked **[Phase 1]** are in the first release.

### 12.1 Fix known problems of the original
- **[Phase 1]** Assistant and home page use the same query. Fixes the "no open tickets" error.
- **[Phase 1]** Warn before leaving the form only when the user typed text (the original warns after a category click).
- **[Phase 1]** Show relative time with a clear label ("2 days ago", hover for full date). The original bell text is cut ("146 ago").
- **[Phase 1]** Search box on the home page. The original has filters only. *Built in C6:* matches part of the title or of the ticket number (not the description yet).
- **[Phase 1]** *Home page, built in C6:* three cards count my requests: **Waiting on approval** (waiting for approval), **Being worked on** (approved and not finished: pending assignment, assigned, being worked on; this follows the reference site, which counts a request that waits for a resolver as being worked on), **Resolved** (resolved or done). Requests that need changes, were withdrawn or were rejected are in the list but not on a card. The cards count all my requests, whatever the filters say. The list pages with Prev and Next and shows "Showing 21–40 of 57"; the web address keeps the filters and the page, so Back, Forward and bookmarks work.
- **[Phase 1]** Allow priority change by the requester with a note, or by the resolver. The original blocks it.
- **[Phase 1]** Show who the assignee is and the expected response time.

### 12.2 Better ticket handling
- **[Phase 1]** Comments with attachments, edit and delete within 5 minutes, and @mentions.
- **[Phase 1]** Email and in-app notifications; user can set which events notify.
- **[Phase 1]** Approver gets an email with Approve / Reject / Request changes buttons and a required reason.
- **[Phase 1]** Rejected status with reason shown to the requester.
- **[Phase 2]** Reopen a resolved ticket within 7 days.
- **[Phase 2]** SLA timers by priority, with escalation to the group lead.
- **[Phase 2]** Duplicate detection while the user types.
- **[Phase 2]** Delegate approval when the manager is on leave.
- **[Phase 2]** Watchers / CC and "raise for someone else".

### 12.3 Better AI
- **[Phase 1]** "Draft with AI" shows a filled form to review and edit before submit. It asks one follow-up question if data is missing.
- **[Phase 1]** Assistant can answer "what is the status of my ticket", add a comment (after the user confirms) and explain what happens next.
- **[Phase 2]** Self-help: suggest knowledge base articles before a ticket is made.
- **[Phase 2]** Resolver tools: ticket summary, suggested reply, similar solved tickets.
- Safety: the assistant acts only for the signed-in user, never shows internal comments, and asks for confirmation before any write.

### 12.4 Missing roles built in from the start
- **[Phase 1]** Approver inbox: list of requests waiting for me, with filters.
- **[Phase 1]** Resolver queue: unassigned, assigned to me, by group; pick up, reassign, change status, internal notes.
- **[Phase 1]** Admin console: users, roles, groups, categories, sub-categories, custom fields, approval rules, routing rules. No code change is needed to add a category.
- **[Phase 2]** Reports: volume, time to resolve, SLA misses, backlog, by group and category. CSV export.
- **[Phase 2]** Audit log viewer for admins.

### 12.5 Quality and operations
- Responsive layout and keyboard access (WCAG AA).
- Dark mode (Phase 2).
- Rate limit for AI calls per user per day.
- Virus scan for uploads; block `.exe` and `.dll` by default (the original allows them, which is a risk). Admin can allow them.
- Seed data and a demo mode with fake users, so the app can be tested without Google login.

### 12.6 Nudge (poke) the person on the current step **[Phase 1]**

**Goal:** The requester can remind the person who holds the ticket, when a step is slow. This works for every step, not only the resolver team.

**Who can be nudged (by step):**
| Current step | Person nudged | Escalation target |
|---|---|---|
| Waiting for approval | Approver (manager) | Approver's manager, or the delegate |
| Pending Assignment | Resolver group (all members, or the group lead) | Group lead, then IT/HR/Admin head |
| Assigned / Being worked on | Assignee | Assignee's group lead |
| Needs changes | Requester (reminder from the resolver or approver) | None |

**Rules:**
- The Nudge button shows on the ticket page and on the ticket row in the list. It is active only after a wait time is passed (set by admin per step and priority; example: approval 24 h, assignment 4 h for High, 24 h for Low).
- Before that time, the button is disabled and shows "You can nudge in 2 h 10 min".
- One nudge per step every N hours (default 8 h). Maximum 3 nudges per step.
- After the maximum, the button changes to "Escalate". It notifies the escalation target and the group lead. The requester must give a short reason.
- The requester can add an optional message (max 280 characters). Default text: "Gentle reminder: TN-000028 is waiting on you."
- Sending a nudge never changes the ticket status.

**Delivery:**
- In-app notification (bell) and email.
- Chat message (Slack or Google Chat) when the integration is on, with buttons: Open ticket, Snooze 4 h, Reassign (resolver side).
- The message shows the ticket title, priority, how long it has waited, and the number of past nudges.
- Do not include internal comments or private data in the message.

**Display:**
- Each nudge is a line in the Activity timeline: "Shubhankar nudged Rukmangadha (approver), 2nd nudge". Visible to the requester, the person nudged and the resolver group.
- The stepper shows a small clock icon with the wait time on the current step ("Waiting 2 days").
- The resolver queue sorts nudged tickets higher and shows a "Nudged ×N" badge.

**Anti-abuse and safety:**
- Rate limits as above. Admin can change them.
- Muted during the person's leave or out-of-office. The nudge then goes to the delegate or the escalation target.
- Quiet hours (default 20:00 to 09:00 in the person's time zone): the message is held until morning, except for Critical priority.
- Admin report: tickets with most nudges, slowest steps, slowest people and groups. Use for process fixes, not for blame.

**Data model additions:**
- `Nudge(id, ticket_id, step, from_user_id, to_user_id, message, channel, created_at, sequence_no, escalated bool)`
- `StepPolicy(id, step, priority, nudge_after_minutes, repeat_every_minutes, max_nudges, escalate_to)`
- `UserAvailability(user_id, delegate_id, from, to)`

**Acceptance criteria:**
1. The button is disabled before the wait time and shows the time left.
2. A nudge creates a timeline entry, a notification and an email to the right person for each step in the table.
3. The 4th attempt is blocked and an Escalate action is offered.
4. A nudge to a person on leave goes to the delegate.
5. A nudge never changes the status.

**Option for later:** automatic nudges. The system sends a reminder by itself when the SLA is 80% used, and escalates at 100%.

## 13. Delivery plan
| Phase | Scope |
|---|---|
| 0 | Project setup, design tokens, component library, auth (Google SSO) |
| 1 | Requester flow, approver inbox, resolver queue, admin console, AI drafting, notifications, audit log |
| 2 | SLA, reports, knowledge base and self-help, duplicate detection, reopen, dark mode |
| 3 | Chat integration, asset link, onboarding workflows, mobile PWA |

Acceptance for Phase 1: every screen in section 3 exists, matches `docs/reference/` within the visual test limit, and all 7 categories work end to end for all 4 roles.
