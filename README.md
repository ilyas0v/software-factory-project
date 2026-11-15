<div align="center">
<a href="https://www.aihero.dev/cohorts/software-factories-for-real-engineers-xdy1m">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://res.cloudinary.com/total-typescript/image/upload/v1786022423/github-project-header-dark_2x.png" />
    <source media="(prefers-color-scheme: light)" srcset="https://res.cloudinary.com/total-typescript/image/upload/v1786022424/github-project-header-light_2x.png" />
    <img src="https://res.cloudinary.com/total-typescript/image/upload/v1786022424/github-project-header-light_2x.png" width="421" height="102" />
    </picture>
</a>
</div>
<br/>

> The exercise repo for [Software Factories for Real Engineers](https://www.aihero.dev/cohorts/software-factories-for-real-engineers-xdy1m) (Cohort 005), a cohort-based course from Matt Pocock on building a software factory: agents that explore, implement and review your code, with the checks and feedback loops that keep them honest.

This is a full-stack course platform (think a mini Udemy) built with React Router, TypeScript, SQLite, and Drizzle ORM. It's the same codebase you met in the AI Coding Crash Course. Throughout this course, you'll put the brakes on first (review, automated checks, feedback loops), then build a factory that runs your agent in GitHub Actions.

Any coding agent that runs in a terminal and uses skills will work. Claude Code is the one used in the videos.

## Before You Start

**The [AI Coding Crash Course](https://www.aihero.dev/workshops/ai-coding-crash-course) is a prerequisite.** This course assumes you've done it, and builds directly on its ideas: context, `AGENTS.md`, skills, grilling, specs and tickets. If a lesson says "as we know from the crash course", that's where to look.

### Choosing Your Plan And Model

This course is written for Opus-level models. Budget for it:

- **$100/month is the practical minimum.** The Crash Course said a $20 plan was just enough; that advice doesn't hold here. You'll spend tokens freely while prototyping, and the factory adds its own usage on top.
- **The factory runs Opus on your subscription.** The GitHub Actions workflows run Claude Code with a token generated from your own Claude subscription.
- **Not using Claude?** Codex, OpenCode, Pi and other agents can't use a ChatGPT-style login inside CI. To run the factory with them, you'll need a provider API key, billed per token. GitHub Copilot is the exception: it runs on a Copilot plan, with a fine-grained personal access token that has the "Copilot Requests" permission, saved as the `COPILOT_GITHUB_TOKEN` secret. Its model is `claude-opus-5.5`, which needs Copilot Pro+, Max, Business or Enterprise; on another plan, pick a model your plan includes, such as `claude-sonnet-4.5`.

### Prerequisites

- [Node.js](https://nodejs.org/) v22+ (ships with npm v10+). This repo uses **npm**, not pnpm.
- [git](https://git-scm.com/)
- A GitHub account and the [GitHub CLI](https://cli.github.com/) (`gh`), logged in: run `gh auth status` to check, or `gh auth login` to sign in
- [jq](https://jqlang.org/download/), which some of the course scripts need
- A coding agent, installed and logged in (see the Crash Course)
- **On Windows, use [WSL](https://learn.microsoft.com/en-us/windows/wsl/install).** The course runs bash scripts, and `.claude/skills` is a symlink that a plain Windows checkout can break. Clone the repo inside WSL, not onto your Windows drive.

Quick check:

```bash
node --version   # v22 or later
git --version
gh auth status
jq --version
```

## Getting Started

```bash
# 1. Clone the course repo
git clone https://github.com/ai-hero-dev/cohort-005-project.git
cd cohort-005-project

# 2. Fork it into your own GitHub repo
npx ai-hero-cli fork

# 3. Install dependencies
npm install

# 4. Run database migrations and seed data
npm run db:migrate
npm run db:seed

# 5. Start the dev server
npm run dev
```

The app will be running at `http://localhost:5173`. Use the floating DevUI panel to switch between users.

### What `fork` does

`npx ai-hero-cli fork` turns your clone into your own repo:

- It replaces the folder's git history with a single fresh commit on `main`.
- It creates a new **public** GitHub repo on your account and pushes to it as `origin`.

It needs to be public: GitHub Actions minutes are free on public repos, and the factory runs there. Your issues live on your repo too, so the agent's backlog is yours, never the course repo's.

### Signing Up Later

You don't need these yet, but you'll be asked for them along the way. Both have a free option:

- **[Knock](https://knock.app/)**, a free Developer account, when you build notifications. Its keys go in `.env`, which is gitignored.
- **[tldraw](https://www.tldraw.com/)**, for whiteboarding your tasks. Any drawing app will do.

## Scripts

| Command                      | Description                                  |
| ---------------------------- | -------------------------------------------- |
| `npm run dev`                | Start the development server                 |
| `npm run build`              | Build for production                         |
| `npm run test`               | Run tests with Vitest                        |
| `npm run test:watch`         | Run tests in watch mode                      |
| `npm run typecheck`          | Type-check the project                       |
| `npm run db:generate`        | Generate a migration from the schema         |
| `npm run db:migrate`         | Run database migrations                      |
| `npm run db:seed`            | Reseed the database (drops and recreates it) |
| `npm run reset <slug>`       | Reset your repo to a lesson checkpoint       |
| `npm run cherry-pick <slug>` | Cherry-pick a lesson's solution              |
| `npm run pull`               | Merge the course repo's latest `main` in     |

## Course Structure

The course works through this codebase in eight sections:

1. **Before We Start**: Repo setup, choosing a model, the [Discord](https://www.aihero.dev/discord), office hours, and how to take the course.
2. **Domain Language**: Giving you and your agent a shared vocabulary.
3. **Wayfinder**: Charting a map of the work before you build it.
4. **Review**: Reviewing what your agent produces.
5. **Codebase Design**: Shaping the codebase so agents can work in it.
6. **Feedback Loops**: Automated checks that catch mistakes before you do.
7. **Software Factory Part One**: Running your agent in GitHub Actions.
8. **Software Factory Part Two**: Choosing the infrastructure your factory runs on, and designing the jobs you want it to do.

## Navigating Lessons

Each lesson that involves code has a checkpoint commit on the `live-run-through` branch, addressed by its **slug**. To jump to any point:

```bash
# Reset to a lesson's checkpoint (run with no slug to pick from a list)
npm run reset <slug>

# Cherry-pick a lesson's solution if you want to skip ahead
npm run cherry-pick <slug>
```

`reset` is destructive: it discards your commits and uncommitted changes that aren't in the checkpoint. It asks before it does, but commit or branch anything you want to keep first. `npm run reset main` takes you back to the starting point.

After a reset or cherry-pick, the code may need a different database or new dependencies. If in doubt, run all three:

```bash
npm install         # if package-lock.json changed
npm run db:migrate  # if the schema changed
npm run db:seed     # if the seed data changed
```

Your `.env` is gitignored, so it survives a reset.

## Troubleshooting

### "Could not locate the bindings file"

better-sqlite3's native binding was never built. This usually means `ignore-scripts=true` is set in your own npm config, so `npm install` skipped its install script. Rebuild it:

```bash
npm rebuild better-sqlite3 --ignore-scripts=false
```

## In-app notifications

The application integrates Knock's React feed in a right-hand drawer. Desktop uses the sidebar trigger; mobile uses a header bell and a full-screen modal with focus containment. Escape and the close button return focus to the trigger. Mobile navigation is available through the header menu.

The six types cover new questions, discussion replies, Refund Request opening/approval/decline, and Seat claims. New questions go to the owning Instructor. Replies go to the question author and earlier nondeleted participants who remain entitled to the discussion. Refund Request opening goes to Platform Admins, decisions to the buyer, and Seat claims to the purchasing Team Admin. The actor is always excluded and each recipient receives at most one item per event. Instructor replies from both the lesson and question queue are covered. Existing email behavior is unchanged.

Opening the drawer leaves read state unchanged. The badge counts unread items (display capped at `99+`); a click, individual mark, or mark-all action updates Knock's read state. All/Unread filters and pagination use the supplied feed. Preferences at `/settings/notifications` affect future notifications and pending sends; opting back in does not backfill suppressed events. Historical notifications remain. There is no automatic expiry, grouping of distinct events, or archive/delete control. History may contain old context after access changes, but every click is resolved by Cadence using the signed-in recipient and current authorization. Removed or inaccessible targets show a safe fallback. Discussion links land at the exact comment; Refund Request links use the current review status.

### Configuration and activation

Use `.env.example` as a reference; preserve existing secrets. Notifications remain off until `KNOCK_NOTIFICATIONS_ENABLED=true`. Local development reads `.env`; deployment reads environment variables. Never expose the secret API key or signing key through Vite/public variables. Tokens are signed on the server with numeric-second timestamps, a 15-minute expiry, explicit own-feed read/write grants, and no profile-write permissions. The browser skips inline identification; recipients are created by the server's workflow trigger. Session responses are not cacheable, tokens refresh through the authenticated endpoint, and switching users tears down the previous feed/socket.

Set a unique `KNOCK_USER_NAMESPACE` per database. Keep it stable across restarts, and **rotate it after destructive reseeding** so reused numeric user IDs cannot inherit another person's provider history. Development/production require matching key prefixes and separate configuration. Enhanced security must be verified in the actual Knock environment before setting `KNOCK_ENHANCED_SECURITY_CONFIRMED=true`.

Create a workflow keyed by `KNOCK_WORKFLOW_KEY` in the selected Knock environment. It must contain **only one in-app feed step**, targeting `KNOCK_FEED_CHANNEL_ID`, without batching, aggregation, delays, expiry, or additional delivery channels. Its text can use `{{ data.message }}` and `{{ data.context }}`; its action URL is `{{ data.url }}`. Preserve trigger data (`notification_id`, `kind`, `message`, `context`, `url`) on the feed item. Keep Free-plan branding. These are manual provider configuration requirements, not operations performed by installation or app startup. See [Knock's React feed](https://docs.knock.app/in-app-ui/react/sdk/overview) and [feed authentication](https://docs.knock.app/in-app-ui/security-and-authentication).

The generated migration adds only `notification_outbox`, `notification_preferences`, and their indexes. On an existing database, `npm run db:migrate` preserves existing rows. A fresh database can use `npm run db:seed`, which rebuilds the entire local fixture and includes a skipped example outbox row that can never be dispatched. **Obtain the operational approval required by AGENTS.md before either command.** No migration or seed runs during install, build, app startup, or dispatch.

### Delivery worker

Each successful domain change and its notification outbox rows commit in one SQLite transaction. A failed outbox insert rolls back the domain change. Network calls happen outside that transaction and cannot turn a successful action into a failed response. Run the separately approved dispatcher against the same database as the application:

```bash
# Up to 20 queued notifications, then exit. Writes the local DB and hosted Knock data.
npm run notifications:dispatch -- --once 20

# Service mode: repeated batches of up to 20 every five seconds.
npm run notifications:dispatch -- --watch 20
```

Do not run these commands without approval for the exact database, Knock environment, and send bounds. Development sends consume the shared account allowance. The worker never sends the seed example. It rechecks recipient eligibility and opt-outs before delayed delivery, claims each row with a lease, and uses a stable per-row idempotency key and immutable trigger body. Retry uses exponential backoff, with at most ten attempts and a 20-hour ambiguity window. Rows exceeding either limit become `failed` for manual reconciliation before Knock's documented 24-hour idempotency window expires. They are never blindly replayed. No automatic deletion of queue/history records is configured.

An `accepted` outbox row records Knock's `workflow_run_id` and API acceptance, **not confirmed feed delivery**. Knock owns downstream workflow execution. Inspect provider workflow/message logs and the actual feed when verifying delivery or investigating failures. Sanitized `last_error` codes distinguish a request failure, ineligible recipient, and required reconciliation; keys, SDK errors, and private payloads are never persisted in error fields. Reconcile ambiguous/failed rows against provider evidence before authorizing any resend.

Before enabling production, verify populated-feed delivery and usage, read-state persistence across sessions, separate development/production identities, account switching/reconnect, SSR/hydration, mobile/keyboard behavior, and provider rejection of expired/missing/invalid/other-person tokens. The previous setup check's unresolved token-expiry finding is tracked in [Validate Knock feed behavior and token expiry before integration sign-off](https://github.com/ilyas0v/software-factory-project/issues/10). Local cryptographic tests verify correct JWT construction; they do not establish provider-side enforcement. No provider provisioning, live sends, or deployment is part of the automated test suite.

### Development validation tools

`node --import tsx scripts/verify-knock-auth.ts` makes development-only GET requests, including expired-token controls; it never creates people or sends messages. `node --import tsx scripts/validate-knock-live.ts --plan` prepares a local immutable plan for two synthetic people and six messages (one per catalogue type). Both tools suppress keys, tokens, and raw provider errors. Reports and the send journal stay in the gitignored `reports/knock-validation/` directory.

After separate exact-operation approval and workflow setup, `node --import tsx scripts/validate-knock-live.ts --send` sends the bounded plan once and checks actual feed IDs. A saved send journal prevents accidental reruns. `--verify` performs only GET requests against those populated feeds, including cross-person, invalid-token, and expired-token controls using both the application and official SDK signers. `--exercise-state` makes two hosted updates (one read, one seen), then verifies persistence with fresh tokens; it also requires explicit approval. Do not reset the plan/journal, resend, or clean up hosted resources without a separately reviewed operation.

In development, `/validation/notifications?person=A` (or `B`) renders the actual React feed/drawer against the saved synthetic plan without accessing the app database. Its token endpoint is loopback-only, and both routes are excluded from production builds. Opening/filtering is read-only; using read-state controls performs hosted mutations and requires the appropriate test approval. The harness never accepts arbitrary provider identities.

**Observed November 15, 2026 in `cadence-dev` Development:** the `cadence-in-app` workflow was committed only to Development with one in-app step; six messages arrived exactly once across the two synthetic feeds; cross-person and invalid-token checks passed; read/seen changes persisted with fresh tokens. Expired tokens from both signers still returned HTTP 200 on both populated feeds. Direct browser authentication therefore remains disabled pending a reviewed authorization-gateway or provider decision. See the sanitized [validation evidence](docs/validation/knock-development-2026-11-15.json). The six synthetic messages are retained; no cleanup or production changes were authorized. Browser/mobile/realtime behavior and the billing-meter delta are not yet signed off.

## Tech Stack

- **Framework:** [React Router](https://reactrouter.com/) v8 with SSR
- **Language:** TypeScript 5.9
- **Database:** SQLite via [Drizzle ORM](https://orm.drizzle.team/)
- **Styling:** Tailwind CSS 4 + [shadcn/ui](https://ui.shadcn.com/)
- **Testing:** [Vitest](https://vitest.dev/)
- **Build:** [Vite](https://vite.dev/) 7

## License

This repository is for students of [Software Factories for Real Engineers](https://www.aihero.dev/cohorts/software-factories-for-real-engineers-xdy1m). All rights reserved.
