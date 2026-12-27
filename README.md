# anon-chat

Anonymous room-based chat app with a Next.js frontend and a Node.js WebSocket backend.

- Create or join rooms with a display name. Share the invite link to share the room’s message key.
- Attach or paste JPEG, PNG, GIF, and WebP images into the chat composer.
- Select an online participant for a one-to-one voice or video call. Use the call controls to mute, disable the camera, or hang up.
- Calls use WebRTC and require a microphone or camera permission on HTTPS or localhost. The default STUN setup supports direct connections. Restrictive networks can require a TURN relay.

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

Set `NEXT_PUBLIC_WS_URL=ws://localhost:10000` for local development.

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
Backend WebSocket: `ws://localhost:10000`

## Build and Lint

```bash
npm run lint
npm run build
```

## Production

The frontend uses the existing [anon-chat Vercel URL](https://anon-chat2.vercel.app/). Configure its `NEXT_PUBLIC_WS_URL` with the running backend’s secure WebSocket URL. Deploy the matching `server` code to Render to enable participant lists and call signaling.
