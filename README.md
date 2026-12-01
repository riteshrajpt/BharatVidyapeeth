# BharatVidyapeeth

A learning platform for curious minds. Explore practical courses, learn at your own pace, and manage your teaching or learning in one place.

## The experience

- A responsive homepage with real course recommendations and topic discovery.
- A searchable course library with category filters, shareable search URLs, and price/name/date sorting.
- Course details with expandable lesson outlines, instructor profiles, enrollment, and a learning bag.
- Accessible login, signup, email verification, and password recovery.
- Learner profiles, enrolled courses, saved progress, and a focused video lesson player.
- Instructor insights, draft/published course management, and a three-step course builder.
- Account settings and a contact form with submission feedback.

The design uses a shared light, green-accented visual system, responsive navigation, keyboard-operable controls, loading states, and actionable error and empty states. Route-based code splitting keeps authoring and chart tools out of the initial homepage bundle.

## Run locally

The current setup has been verified with Node.js 24.22.3. The project uses React 18, Create React App, Tailwind CSS, Express, and MongoDB.

1. Install frontend and backend dependencies:

   ```sh
   npm install
   npm install --prefix server
   ```

2. Copy `.env.example` to `.env` and `server/.env.example` to `server/.env`. On PowerShell:

   ```powershell
   Copy-Item .env.example .env
   Copy-Item server/.env.example server/.env
   ```

3. Add your development credentials. Generate a JWT secret with:

   ```sh
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   Put the result in `JWT_SECRET` in `server/.env`. See [backend configuration](server/README.md) for MongoDB, Gmail SMTP, Cloudinary, Razorpay, and password-reset URL settings. Keep secrets in your local environment files; they are ignored by Git. Only the public Razorpay key ID belongs in the frontend configuration.

4. Start both services:

   ```sh
   npm run dev
   ```

   Frontend: <http://localhost:3000>

   Backend health: <http://localhost:4000>

   To run each separately, use `npm start` and `npm run dev --prefix server` in separate terminals. Backend changes, including `server/.env`, reload automatically. Restart the frontend after changing its `.env`.

The backend can start before third-party services are configured. Its health endpoint reports the MongoDB connection state; database routes return HTTP 503 until connected. The course library shows a retry state when the API is unavailable.

## Verify changes

```sh
npm test -- --watchAll=false --runInBand
npm test --prefix server
npm run build
```

The interaction tests cover mobile navigation, course search/sorting/filtering, empty/error states, invalid course links, password visibility, enrolled-course navigation, dashboard permissions, and confirmation dialogs. Tests use fictional local fixtures and do not send email, create payments, or modify the database.

Signup uses the latest six-digit code sent to the entered email address. Codes expire after five minutes. Invalid or expired codes can be retried on the verification page without re-entering signup details. Successful verification creates the account and signs the learner or instructor into their workspace. Authentication tests also cover OTP expiry, resending, delivery failures, email normalization, and session creation.

## Project structure

- `src/pages` — public pages, account flows, and workspace shells.
- `src/components/Common` — branding, navigation, cards, dialogs, and page feedback.
- `src/components/core` — authentication, course details, instructor/learner workflows, and lessons.
- `src/styles` — shared visual system, workspace styles, and responsive rules.
- `src/hooks/useCourseCatalog.js` — shared catalog loading and request deduplication.
- `server` — Express routes, controllers, MongoDB models, and service integrations.

## Deployment configuration

### Vercel frontend

Deploy the repository root (`.`), using the Create React App framework preset. The root `package.json` pins Node.js to `24.x`, matching the runtime tested locally and overriding the project's Node.js selection. In Vercel, also set **Settings → Build and Deployment → Node.js Version** to **24.x** so the dashboard agrees with the repository. Node.js 18 is discontinued.

The checked-in `vercel.json` sets `npm run build` as the build command, `build` as the output directory, and serves `index.html` for client-side routes such as `/courses` and `/update-password/:token`.

Before building, add these frontend environment variables in Vercel:

- `REACT_APP_BASE_URL`: the deployed HTTPS backend address ending in `/api/v1`. A localhost address will not reach your deployed backend.
- `REACT_APP_RAZORPAY_KEY`: your public Razorpay key ID. Keep the Razorpay secret and all other server credentials in the backend environment.

Deploy the latest commit on `main`; redeploy after changing environment variables, since Create React App includes them at build time.

### Backend

Deploying the frontend does not deploy the Express backend. Configure its credentials separately using `server/.env.example`, and set backend `FRONTEND_URL` to the deployed frontend origin. Password-reset emails use that origin. On static hosts other than Vercel, configure the same `index.html` fallback for client-side routes.
