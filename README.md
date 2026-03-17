# anon-chat

Anonymous room-based chat app with a Next.js frontend and a Node.js WebSocket backend.

## Stack

- Frontend: Next.js 16, React 19, TypeScript, Tailwind CSS 4
- Backend: Node.js, Express 5, `ws`

## Prerequisites

- Node.js 20.9.0 or newer
- npm 10 or newer

## Setup

Install frontend dependencies:

```bash
npm install
```

Install backend dependencies:

```bash
cd server
npm install
cd ..
```

Create environment file at project root:

```bash
cp .env.example .env
```

Update `.env` values if needed.

## Run

Start backend server:

```bash
cd server
npm run dev
```

Start frontend app (new terminal):

```bash
npm run dev
```

Frontend: `http://localhost:3000`
Backend WebSocket: `ws://localhost:5000`

## Build and Lint

```bash
npm run lint
npm run build
```
