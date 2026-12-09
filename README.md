# Squash

Squash is a project workspace for Engineering and QA. **My Work** opens after sign-in and gathers assignments, ready work, bug corrections, eligible QA validations, deadlines, and blockers across accessible projects. **Overview** summarizes the portfolio. **Projects** lets you search, create, and manage active and archived projects. The sidebar keeps My Work, the portfolio overview, the project directory, and multiple expanded project folders available throughout the signed-in app. Inside a project, **Overview** shows delivery progress and what needs attention, **Backlog** helps prioritize actionable work, and **Work Tree** organizes the shared hierarchy, including releases and milestones. Engineering and QA each offer Board and List views for work and a dedicated queue for defects.

Bugs follow one lifecycle from triage through Engineering and QA validation. Project owners can manage access and invitations, manage authorized GitHub repositories in Project Settings, and publish an explicit selection of tickets as a public demonstration.

## Data and routes

React, Vite and React Router use the existing Squash API. The signed-in application shares its permitted project list. The global dashboard reads each active project's work graph for verified completion, assignments, blockers, dates, and recent ticket updates. Returning to a loaded tab refreshes stale data in the background. The ticket drawer reads activity history when opened.

### Work queries and priority definitions

Use `#` followed by a ticket number for an exact project-local lookup. Work filters combine with AND. The workspace URL carries search, priority, assignee, readiness, type, discipline and archived filters. Project access still applies when opening a URL. Named queries are saved in the current browser for the signed-in account, project and workspace.

| Priority | Meaning | Existing API value |
| --- | --- | --- |
| P0 | Stop current work for a production outage, security containment or comparable immediate impact. | `critical` |
| P1 | Address next to unblock a committed release or resolve major user impact. | `high` |
| P2 | Plan in the normal execution queue for the current scope. | `medium` |
| P3 | Schedule after higher-priority committed work. | `low` |
| P4 | Defer to a later planning cycle unless scope changes. | Reserved |
| P5 | Keep for consideration without a delivery commitment. | Reserved |

Sort P0 through P5, then use the existing manual rank within a priority. Dates remain independent commitments and QA severity still measures defect impact. The four existing API values keep their stored order. P4 and P5 need coordinated API, persistence and consumer support before they become selectable.

| Link | Destination |
| --- | --- |
| `/dashboard` | My Work and the default Crossworld sign-in destination |
| `/dashboard/overview` | Portfolio overview with project progress and recent activity |
| `/projects` | Project directory with active and archived lists |
| `/projects/:slug` | Project overview |
| `/projects/:slug/backlog` and `/projects/:slug/tree` | Backlog and Work Tree |
| `/projects/:slug/sprints` and `/projects/:slug/calendar` | Sprint planning and the project calendar |
| `/projects/:slug/engineering/board`, `/engineering/list`, `/engineering/bugs` (after the project path) | Engineering work and bugs |
| `/projects/:slug/qa/board`, `/qa/list`, `/qa/validations` (after the project path) | QA work and bug validations |
| `/projects/:slug/tickets/:number` | Shareable ticket drawer |
| `/projects/:slug/settings` | Project settings for owners |
| `/invite#…` | Invitation acceptance |
| `/public/demo` | Published demo directory. Opens the workspace directly when one demo is available. |
| `/public/project/:projectId` | Read-only workspace built from the project's published snapshot. The `view` and `item` parameters open a workspace view and a published ticket. |

Browser sign-in retains the requested local path, query and fragment. Project owners can change the slug in settings. Links using the old slug stop working, while tickets and membership stay attached to the project’s internal ID.

Project owners can move active work up or down within its existing Backlog priority group. Priority filters retain the controls. Clear the search and other filters to see the complete group before moving a ticket. Existing tickets use due date and ticket number until the first manual move. New and reprioritized tickets follow manually ranked tickets in their group.

The ticket types are Release, Milestone, Objective, Task, Subtask and Bug. New releases are top-level. Milestones may be top-level or belong to a release. Objectives group work, Tasks can contain Tasks and Bugs, and Subtasks require a Task or Bug parent. The package exports the shared Work Management component and authenticated API client for integrations.

Use **Edit plan** in Work Tree to update a release, milestone, or objective. Smaller roadmap order values appear first among siblings, with unranked items afterward. Overview follows the same hierarchy order. **Edit scope** changes the planning parent of an actionable ticket, and **Release details** opens readiness and delivery information.

Add a release in the Work Tree and enter a version and optional codename. Set a due date for a scheduled release. A release on scope completion can stay undated. Move unfinished work to a later release by editing its parent. After verification of scope and criteria, record actual delivery with evidence from the release drawer. The History tab keeps the scope and evidence used at delivery.

In Sprints, project owners can create date ranges and assign Tasks, Subtasks, and Bugs. Each ticket may belong to one sprint. Select the next sprint and add a ticket to carry it forward. The ticket keeps its existing Work Tree parent, release scope, and history. Calendar shows ticket deadlines and start dates, dated milestones and releases, recorded release delivery, and sprint ranges with links to scheduled tickets. Choose a day to narrow the agenda or show the full month.

Use the GitHub repositories tab in Project Settings to connect GitHub and manage project links. In a ticket’s Discussion tab, load GitHub evidence to browse and attach commits, pull requests, checks, workflow runs, and deployments from linked repositories. Each user authorizes their own GitHub access.

## Local development and release

Set `VITE_API_BASE_URL` in a frontend `.env` file to point at a running [Squash backend](https://github.com/Rduffard/crossworld_backend). Then run:

```sh
npm ci
npm run dev
npm run lint
npm run build
```

For the Work Tree planning regression, start the native disposable ASP.NET/PostgreSQL fixture described in the Crossworld backend README. Enable lifecycle writes and give fixture actor 2 a planning grant on project `100000000000000000000001`. Set `SQUASH_ROADMAP_API` to the fixture API origin and run `node --test tests/roadmap-browser.mjs`. The test uses synthetic authentication and writes only to that fixture.

The full browser regression uses Playwright Chromium and the disposable Workshop PostgreSQL backend on loopback port 5087. Start the native fixture with lifecycle writes enabled, install Chromium using `npx playwright install chromium`, and run `npm run test:browser`. Supply `SQUASH_TEST_PSQL` and `CROSSWORLD_FIXTURE_PG_PORT` for a local PostgreSQL fixture when needed. The private backend's ASP.NET Core workflow provides the same isolated browser coverage. The [deployment workflow](.github/workflows/deploy.yml) runs lint and frontend unit checks and requires the verified API and Identity revisions before deployment.

Built by Romain Duffard. [Original project walkthrough](https://drive.google.com/file/d/1DIwfEbfLLPEC31r-mL7Kx7jRrh3YA7Bg/view?usp=sharing)

### Retained Work drafts

Closing a ticket drawer with unsaved changes retains the draft in memory. Choose **Recover draft** in that project to continue editing, or **Discard draft** to clear it. If Squash detects that project access has changed, it closes the editor and hides the protected project while retaining the draft. Squash scopes it to the account and project and, for edits, to the original ticket and revision. It retains one open draft per project, including form fields and unposted comment text. File selections are excluded.

**Recover draft** checks current access before opening the editor. Closing a recovered editor leaves it available for another explicit recovery. Saving or posting a recovered draft requires a separate action. Squash checks current permissions and the ticket revision before sending that action. A revision conflict preserves your edits for review and lets you discard them and load the current ticket. The server independently enforces membership, role, ticket revisions and workflow rules when handling writes.

Retention lasts across authenticated workspace navigation within the same browser tab. Reloading, closing the tab, leaving the signed-in application, logging out or switching accounts clears the retained draft. Recovery ends with the browser process and cannot move between tabs or devices. The draft recovery feature writes nothing to browser storage. An explicitly submitted new ticket still uses the existing session-scoped retry record if the result is ambiguous.

Squash detects remote membership changes through its normal foreground refreshes and polls. The server denies new protected requests after revocation. Already-authorized requests may finish during detection, and previously delivered data cannot be recalled from outside the application interface.
