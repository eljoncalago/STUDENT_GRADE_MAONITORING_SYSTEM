# SGMS — Student Grade Management System (v1.1.1)

A school grading system built entirely on **Google Apps Script**:
- **Backend:** Apps Script (`.gs` files) — students, terms, activities, scores, QR codes, admin auth, audit log, print reports.
- **Frontend:** Server-rendered HTML templates (`.html` files) served by `HtmlService`, calling the backend via `google.script.run`.
- **Database:** A **Google Sheet**, created automatically on first run and referenced by its ID in Script Properties (see `Database.gs` → `getSpreadsheet()`). There is no external database — the spreadsheet *is* the database.

## Important: how this actually gets hosted

This is **not** a Node/static-site project that GitHub Pages, Vercel, etc. can run. It's a Google Apps Script project, and Apps Script code only executes inside Google's own infrastructure. That means:

- **GitHub** stores and version-controls the source code. It does **not** run it.
- **Google Apps Script** is what actually runs and "hosts" the app — you deploy it as a **Web App**, which gives you a live URL like `https://script.google.com/macros/s/XXXXXXXX/exec`. That URL is what you share with staff/students.
- **[`clasp`](https://github.com/google/clasp)** (Google's official CLI) is the bridge between the two: `clasp push` sends the code in this repo up to your Apps Script project, and `clasp deploy` publishes a new version at your web app URL.

So the workflow is: **edit code → push to GitHub (history/collaboration) → `clasp push` (sync to Apps Script) → `clasp deploy` (go live)**. There's no separate "hosting provider" to configure beyond your Google account.

## Repo layout

```
sgms/
├── src/                  ← clasp's rootDir — everything here gets pushed to Apps Script
│   ├── appsscript.json   ← Apps Script manifest (web app access/execution settings)
│   ├── *.gs              ← backend (Config, Database, Auth, Students, Scores, QR, Reports, Print, ...)
│   └── *.html            ← frontend pages + shared Styles.html / Scripts.html
├── .clasp.json.example   ← copy to .clasp.json and fill in your own Script ID (see below)
├── .gitignore
└── package.json          ← npm scripts that wrap clasp
```

`.clasp.json` itself is gitignored on purpose — it holds *your* Apps Script project's ID, and that's different every time someone clones this and sets up their own copy (e.g. dev vs. production, or a different school). Each person/environment creates their own from the `.example` file.

## First-time setup (turning this repo into a live app)

1. **Install clasp and log in** (needs Node.js):
   ```bash
   npm install
   npm run login          # opens a Google OAuth flow in your browser
   ```

2. **Enable the Apps Script API** for your Google account (one-time): visit
   https://script.google.com/home/usersettings and turn it on.

3. **Create the Apps Script project.** Two options:
   - **Brand new project:**
     ```bash
     cd src
     npx clasp create --title "SGMS" --type webapp --rootDir .
     cd ..
     mv src/.clasp.json .clasp.json   # move it up so rootDir points at src/ correctly, or just edit rootDir
     ```
   - **You already made a project in the Apps Script editor:** copy `.clasp.json.example` to `.clasp.json` in the repo root and paste in that project's Script ID (find it in the Apps Script editor under **Project Settings**).

   Either way, end up with a `.clasp.json` in the repo root that looks like:
   ```json
   { "scriptId": "your-real-script-id", "rootDir": "src" }
   ```

4. **Push the code up:**
   ```bash
   npm run push
   ```

5. **Deploy it as a web app:**
   ```bash
   npm run deploy -- "v1.1.1 initial deploy"
   ```
   Then, in the Apps Script editor (**Deploy → Manage deployments**), copy the **Web app URL** — that's your live app.

6. **First run:** open the web app URL once. `getSpreadsheet()` in `Database.gs` will auto-create a Google Sheet called *"Student Grading System Database"* and store its ID in Script Properties — this becomes your live database. Then call `initSystem` (Dashboard has a setup action wired to it) to seed default settings/terms, and use the first-admin setup flow in `AuthService.gs` to create your first admin passcode.

## Access & permissions (`appsscript.json`)

The manifest is currently set to:
```json
"webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" }
```
This means the app runs with **your** (the deployer's) Google permissions for everyone who visits it, and **no Google login is required** to open it — which is what lets students scan a QR code and view their record without a Google account, while admins authenticate inside the app via the passcode system instead of Google login. If your school wants Google-account-restricted access instead, change `access` to `DOMAIN` (Workspace domain only) and redeploy.

## Day-to-day workflow

```bash
npm run push              # sync local edits to the Apps Script project (no new deployment)
npm run watch             # same, but auto-push on file save
npm run deploy -- "notes" # publish a new version to the live web app URL
npm run open               # open the live web app in your browser
npm run logs               # tail Stackdriver logs
```

Standard git flow (`git add`, `commit`, `push`) handles GitHub history as usual — `clasp push`/`deploy` are separate steps you run whenever you want those changes to actually go live.

## Notes on the previous AppSheet setup

Earlier versions of this project used **AppSheet** as the interface layer sitting on top of a Google Sheet. This version replaces that entirely with a self-contained Apps Script web app — the Google Sheet is still the data store, but it's now created, structured, and managed directly by the code in `Database.gs`/`Config.gs` (sheet names, headers, and default seed data all live in `Config.gs`). No AppSheet app is required or used anymore; if one still exists from before, it can safely be left alone or deleted once you're confident the new web app has taken over.

## Security notes before going live

- Admin auth uses SHA-256-hashed passcodes (`AuthService.gs`) stored in the `ADMINS` sheet — no plaintext passcodes are stored, but consider this at the level of a shared staff PIN, not a full user-account system.
- Because `access` is `ANYONE_ANONYMOUS`, anyone with a QR link or the app URL can reach `doGet`/`doPost` — admin-only actions are gated by passcode/session checks in the code itself, not by Google's access control. Review `AuthService.gs`'s session handling before deploying to real student data.
- The database spreadsheet itself is only as private as its own Google Drive sharing settings — it's owned by whoever first deployed the app (per `USER_DEPLOYING`), so make sure that account's Drive sharing is locked down.
