# Squash

Squash is a project workspace for Engineering and QA. **Dashboard** summarizes progress and work across your accessible projects. **Projects** lets you find and create projects. Inside a project, **Overview** highlights its health, **Backlog** groups outstanding work by priority, **Work Tree** shows the full hierarchy, and **Releases and Milestones** focuses on delivery. Engineering and QA share the same work records and each offers Board and List views.

Bugs follow one lifecycle from triage through Engineering and QA validation. Project owners can manage access and invitations, link a public GitHub repository in Project settings, and publish an explicit selection of tickets as a public demonstration.

## Data and routes

React, Vite and React Router use the existing Squash API. The signed-in application shares its permitted project list. The global dashboard reads each active project's work graph for verified completion, assignments, blockers, dates, and recent ticket updates. Returning to a loaded tab refreshes stale data in the background. The ticket drawer reads activity history when opened.

| Link | Destination |
| --- | --- |
| `/dashboard` | Global dashboard and the Crossworld sign-in handoff destination |
| `/dashboard/projects` | Project directory |
| `/dashboard/work/:projectId` | Project workspace. The `view` query selects a destination and `item` opens a ticket. |
| `/dashboard/projects/:projectId` | Compatibility link to the same workspace, defaulting to Overview |
| `/dashboard/work` | Compatibility workspace entry for older links |
| `/dashboard/bugs` | Engineering Bugs in the default accessible workspace |
| `/dashboard/bugs/:bugId` | Permission-checked lookup of an existing bug and redirect to its ticket drawer |
| `/invite#…` and `/public/project/:projectId` | Invitation acceptance and public project demonstration |

Existing `engineering-board`, `tasks`, `qa-board` and `qa-tasks` view links select the corresponding presentation within Work. Browser sign-in retains the requested local path, query and fragment.

**Objective** is the display name for the existing `epic` API type. Existing `story` tickets appear as Task and are included in its type filter. The editor keeps `Task (legacy Story hierarchy)` available when a ticket needs the existing Story parent rules. Sprint remains a separate time-based planning group. The package exports the shared Work Management component and authenticated API client for integrations.

## Local development and release

Set `VITE_API_BASE_URL` in a frontend `.env` file to point at a running [Crossworld backend](https://github.com/Rduffard/crossworld_backend). Then run:

```sh
npm ci
npm run dev
npm run lint
npm run build
```

The browser regression suite uses the pinned release backend, a disposable MongoDB replica set and Playwright Chromium. Set `SQUASH_BACKEND_DIR` to the backend checkout and run `npm run test:browser`. The [release workflow](.github/workflows/deploy.yml) provisions these dependencies and deploys after the tests and production backend revision check pass.

Built by Romain Duffard. [Original project walkthrough](https://drive.google.com/file/d/1DIwfEbfLLPEC31r-mL7Kx7jRrh3YA7Bg/view?usp=sharing)

### Retained Work drafts

Closing a ticket drawer with unsaved changes retains the draft in memory. Choose **Recover draft** in that project to continue editing, or **Discard draft** to clear it. If Squash detects that project access has changed, it closes the editor and hides the protected project while retaining the draft. Squash scopes it to the account and project and, for edits, to the original ticket and revision. It retains one open draft per project, including form fields and unposted comment text. File selections are excluded.

**Recover draft** checks current access before opening the editor. Closing a recovered editor leaves it available for another explicit recovery. Saving or posting a recovered draft requires a separate action. Squash checks current permissions and the ticket revision before sending that action. A revision conflict preserves your edits for review and lets you discard them and load the current ticket. The server independently enforces membership, role, ticket revisions and workflow rules when handling writes.

Retention lasts across dashboard navigation within the same signed-in browser tab. Reloading, closing the tab, leaving the dashboard, logging out or switching accounts clears the retained draft. Recovery ends with the browser process and cannot move between tabs or devices. The draft recovery feature writes nothing to browser storage. An explicitly submitted new ticket still uses the existing session-scoped retry record if the result is ambiguous.

Squash detects remote membership changes through its normal foreground refreshes and polls. The server denies new protected requests after revocation. Already-authorized requests may finish during detection, and previously delivered data cannot be recalled from outside the application interface.
