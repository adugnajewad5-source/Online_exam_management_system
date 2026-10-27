# Online Examination Management System

A multi-role web platform for managing the full lifecycle of academic examinations.

## Tech Stack

| Layer    | Technology                          |
|----------|-------------------------------------|
| Frontend | React 18, Vite, TypeScript          |
| Backend  | Node.js, Express, TypeScript        |
| Database | MongoDB Atlas, Mongoose             |
| Shared   | `@exam-system/shared` types package |

## Monorepo Structure

```
online-exam-system/
├── client/           React + Vite frontend
├── server/           Node.js + Express backend
├── packages/
│   └── shared/       Shared TypeScript types and constants
└── docs/             Architecture, backup, and deployment docs
```

## Quick Start

```bash
# Install all workspace dependencies
npm install

# Build shared types (required before starting either app)
npm run build:shared

# Start backend (terminal 1)
npm run dev:server

# Start frontend (terminal 2)
npm run dev:client
```

See `docs/deployment.md` for full setup instructions.

## Roles

- **Admin** — full system access
- **Teacher** — scoped to assigned courses and classes
- **Student** — own data only; requires Admin approval before access

## Documentation

- [Deployment Guide](docs/deployment.md)
- [Backup and Restore](docs/backup-restore.md)
