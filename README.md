# 🐛 Squash -- QA & Bug Tracking Platform

Squash is a full-stack bug tracking and project management platform
designed for modern QA workflows.\
It allows teams to create projects, track defects, analyze status
distribution, and optionally link GitHub repositories to surface live
repository data directly inside the dashboard.

Built as part of a full-stack software engineering curriculum, Squash
demonstrates scalable architecture patterns, JWT authentication, modular
API design, and external API integration.

---

## 🚀 Features

### 🔐 Authentication

- JWT-based authentication
- Protected dashboard routes
- Persistent sessions via localStorage
- Secure backend route protection

### 📁 Projects

- Create and manage projects
- Update project metadata
- Link GitHub repositories (`owner/repo` format)

### 🐞 Bugs / Defects

- Create bugs tied to specific projects
- Bug lifecycle runs from Open / Triage through development, QA and closure.
- Priority levels: `low`, `medium`, `high`, `critical`
- Real-time dashboard statistics

### 📊 Dashboard Analytics

- Bug counts by status
- Bug counts by priority
- Open vs resolved metrics
- Recent activity tracking

### 🐙 GitHub Integration (Optional per project)

- Fetch repository metadata (stars, forks, open issues count)
- Display top 10 open issues
- Direct links to GitHub issue pages
- Inline loading and error handling

---

## 🏗 Architecture Overview

### Frontend

- React (Vite)
- React Router
- Context-based authentication
- Modular loading states (global + scoped)
- BEM-style CSS architecture

### Backend

- Node.js
- Express
- MongoDB (Mongoose)
- JWT authentication middleware
- Modular route structure

### External API

- GitHub REST API
- Repository + Issues endpoints

---

## 🔄 Data Flow

### Initial Boot

Frontend → Express API → MongoDB

1.  User logs in\
2.  JWT is stored\
3.  Projects + bugs fetched in parallel\
4.  Global preloader displays during boot

### GitHub Integration

Frontend → GitHub REST API

1.  Project contains `repoFullName`\
2.  GitHub repository + issues fetched\
3.  Inline preloader shows only in GitHub panel\
4.  Errors handled gracefully without breaking dashboard

---

## 🧠 Loading Strategy

Squash uses a layered loading model:

### 1️⃣ Global Boot Loader

- Triggers during initial workspace load\
- Prevents dashboard flicker\
- Fullscreen preloader

### 2️⃣ Scoped Component Loaders

- Used for GitHub integration\
- Inline loader within GitHub card\
- Does not block entire interface

---

## ⚙️ Installation

### 1️⃣ Clone Repository

git clone `<your-repo-url>`{=html}\
cd squash

### 2️⃣ Install Dependencies

Frontend:

npm install

Backend:

cd backend\
npm install

### 3️⃣ Environment Variables

Backend `.env`:

PORT=3001\
JWT_SECRET=your_secret_key\
MONGO_URI=your_mongodb_connection

Frontend `.env`:

VITE_API_BASE_URL=http://localhost:3001

### 4️⃣ Run Locally

Backend:

npm run dev

Frontend:

npm run dev

---

## 🧪 Example GitHub Integration

To link a repo:

1.  Open a project\
2.  Click "Link Repository"\
3.  Enter:

username/repo

GitHub data will appear inside the project overview.

---

## 🔒 Security Considerations

- JWT verification middleware protects backend routes\
- ProtectedRoute guards frontend dashboard access\
- GitHub integration is read-only and does not require OAuth

---

## 📈 Future Improvements

- Role-based permissions\
- Real-time updates (WebSockets)\
- GitHub OAuth integration\
- Pull request tracking\
- Team member management\
- CI pipeline linking\
- Performance optimizations (React Query / SWR)

---

## Project Pitch

- In this demo video- https://drive.google.com/file/d/1DIwfEbfLLPEC31r-mL7Kx7jRrh3YA7Bg/view?usp=sharing, I explain the core workflow of Squash, a full-stack bug-tracking application. The walkthrough covers project creation, bug management, authenticated routes, and how data flows between the frontend and backend API.

The video also demonstrates a GitHub API integration, where projects can be linked to a public repository to display live repository data such as stars, forks, and open issues. This showcases practical use of third-party APIs alongside custom backend endpoints and client-side state management.

## Links

- Frontend Repository - https://github.com/Rduffard/squash
- Backend Repository - https://github.com/Rduffard/crossworld_backend (Shared with Portfolio Website)
- Project Pitch - https://drive.google.com/file/d/1DIwfEbfLLPEC31r-mL7Kx7jRrh3YA7Bg/view?usp=sharing

## 👨‍💻 Author

Built by Romain Duffard
Software Engineer & QA Professional

---

## 📌 Notes

This project was built as part of a full-stack engineering curriculum
but designed with scalable SaaS architecture in mind.

## Work Management

Open **Work** from the application navigation or open a project from **Projects**. The project explorer groups planning, Engineering and QA. In each discipline, **Work** offers **Board** and **List** with the same filters and records from `/squash/projects/:projectId/work`. Report and link bugs from a testing task, then follow the same bug through development and QA. Test Cases and Test Executions remain roadmap items.

This repository exports the shared Work Management component and its API client through package exports. Ops pins a source revision in its lockfile and supplies the Crossworld API URL and the signed-in user’s bearer token. When the shared frontend changes, update the Ops dependency to the new Squash commit and publish an Ops release.

### Retained Work drafts

Closing a ticket drawer with unsaved changes retains the draft in memory. Choose **Recover draft** in that project to continue editing, or **Discard draft** to clear it. If Squash detects that project access has changed, it closes the editor and hides the protected project while retaining the draft. Squash scopes it to the account and project and, for edits, to the original ticket and revision. It retains one open draft per project, including form fields and unposted comment text. File selections are excluded.

**Recover draft** checks current access before opening the editor. Closing a recovered editor leaves it available for another explicit recovery. Saving or posting a recovered draft requires a separate action. Squash checks current permissions and the ticket revision before sending that action. A revision conflict preserves your edits for review and lets you discard them and load the current ticket. The server independently enforces membership, role, ticket revisions and workflow rules when handling writes.

Retention lasts across dashboard navigation within the same signed-in browser tab. Reloading, closing the tab, leaving the dashboard, logging out or switching accounts clears the retained draft. Recovery ends with the browser process and cannot move between tabs or devices. The draft recovery feature writes nothing to browser storage. An explicitly submitted new ticket still uses the existing session-scoped retry record if the result is ambiguous.

Squash detects remote membership changes through its normal foreground refreshes and polls. The server denies new protected requests after revocation. Already-authorized requests may finish during detection, and previously delivered data cannot be recalled from outside the application interface.
