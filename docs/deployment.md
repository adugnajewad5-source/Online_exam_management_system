# Deployment Guide

## Architecture

| Layer      | Service           | Plan (dev)  | Plan (production)       |
|------------|-------------------|-------------|-------------------------|
| Frontend   | Vercel            | Free (Hobby)| Free (Hobby) is fine    |
| Backend    | Render            | Free tier   | **Starter (paid) required before live exams** |
| Database   | MongoDB Atlas     | Free (M0)   | M10 or higher recommended |

> ⚠️ **Critical:** Render's free tier sleeps after ~15 minutes of inactivity.
> A sleeping backend will drop active exam sessions.
> **Upgrade to a paid Render plan before any real examination takes place.**

## Environment Variables

Copy `.env.example` to `.env` in the `server/` directory and fill in real values.
See `.env.example` for all required keys.

**Never commit `.env` to version control.**
`MONGODB_URI` has no built-in default and must be provided as a deployment secret.
Set `UNIVERSITY_EMAIL_DOMAIN=ginirpolytechnic.edu.et` to enforce the college email
domain for student and teacher accounts. `INITIAL_ADMIN_EMAIL_EXCEPTION` is a
separate, exact email allowlist for the one-time setup and sign-in of the first
administrator; it does not permit public administrator registration.
Student applications are closed unless both `STUDENT_REGISTRATION_START` and
`STUDENT_REGISTRATION_END` are configured as UTC timestamps.

## Phase 2 Authentication

There is no public administrator signup endpoint. To initialize the first administrator,
set `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` temporarily in the process
environment, then run `npm run setup:admin` from the project root. The command only
creates an administrator if none exists, accepts either the configured college domain
or the exact initial-admin exception email, hashes the password, and records the one-time
setup transaction. Clear the two
environment variables after it completes. Never put the initial password in source
control or a committed environment file.

Administrators create teacher accounts through the protected `/api/users/teachers`
endpoint. Students can apply through `POST /api/auth/register` only during the
configured registration window; each new application stays pending until an
administrator approves it through `/api/users/students/:id/decision`. Approved
students receive their FID automatically.

Run the authentication integration tests with `npm run test:auth`. They start an
isolated, temporary MongoDB memory replica set and set `MONGODB_URI` to that local
database before importing server code. If MongoDB Memory Server cannot start, the
tests fail with its startup error; they do not use the application's database URI.

To check the sign-in flow manually:

1. Configure a real `MONGODB_URI`, a random `JWT_SECRET` of at least 32 characters,
   `UNIVERSITY_EMAIL_DOMAIN=ginirpolytechnic.edu.et`, and
   `INITIAL_ADMIN_EMAIL_EXCEPTION=adugna5@gmail.com` in the ignored `server/.env`.
2. Set `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` in the current terminal and
   run `npm run setup:admin` once.
3. Remove those temporary setup variables, then start the server and client.
4. Sign in at `http://localhost:5173` with the administrator university email and
   password. Incorrect credentials should show an error instead of opening a dashboard.
5. To test student approval, configure both registration-window timestamps in the
   server environment and restart the backend. On the login page select **Apply for
   an account** and submit a student application. It must remain pending and cannot
   sign in until approved through the administrator-only
   `/api/users/students/:id/decision` endpoint.
6. Use the protected `/api/auth/me` endpoint to check the current access token. A
   student or teacher token must receive `403` from `/api/users/teachers`; an
   unauthenticated request to `/api/auth/me` must receive `401`. Sign out from a
   signed-in page to revoke that browser session.

## Local Development Setup

```bash
# 1. Install dependencies (run from monorepo root)
npm install

# 2. Build the shared types package first
npm run build:shared

# 3. Copy and fill in server environment variables
cp server/.env.example server/.env
# Edit server/.env with your MongoDB Atlas URI, JWT secret, etc.

# 4. Start the backend (separate terminal)
npm run dev:server

# 5. Start the frontend (separate terminal)
npm run dev:client
```

Frontend: http://localhost:5173
Backend:  http://localhost:3000
Health:   http://localhost:3000/api/health

## Vercel Deployment (Frontend)

1. Push the repository to GitHub.
2. Connect the repository to Vercel.
3. Set **Root Directory** to `client` (and ensure **Include source files outside of the Root Directory in the Build Step** is enabled in Vercel Project Settings).
4. Leave Build/Install overrides blank so `client/vercel.json` handles monorepo workspace install (`cd .. && npm ci --include=dev`), shared package build (`cd .. && npm run build:shared && npm run build:client`), output (`dist`), and SPA route rewrites (`/index.html`).
5. Set environment variable `VITE_API_URL` to your deployed Render backend URL (for example `https://<your-render-service>.onrender.com`).

## Render Deployment (Backend)

1. Connect the repository to Render.
2. Create a new **Web Service**.
3. Set **Root Directory** to `server`.
4. Build command: `npm install && npm run build:shared && npm run build`
5. Start command: `npm start`
6. Add all environment variables from `server/.env.example` in the Render dashboard.

## CI/CD (GitHub Actions — Phase 2P)

Automated pipeline to be configured in Phase 2P:
- Lint + type-check on every pull request.
- Unit and integration tests.
- Deploy to Vercel and Render on merge to `main`.

## Pre-Production Checklist

- [ ] Backend deployed to Render **paid** plan (no sleep-on-idle).
- [ ] MongoDB Atlas cluster upgraded from M0 free tier.
- [ ] All `.env` values set in Render dashboard (no placeholder values).
- [ ] CORS `FRONTEND_URL` set to the exact production Vercel URL.
- [ ] MongoDB Atlas network access restricted to Render's outbound IPs.
- [ ] Atlas continuous backup and PITR enabled on production cluster.
- [ ] Health check endpoint responding: `GET /api/health` → `{ status: "ok" }`.
- [ ] At least one full backup restoration test completed and documented.
