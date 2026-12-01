# Local development

The frontend runs at http://localhost:3000 and the backend at http://localhost:4000.
From the repository root, install dependencies with `npm install`, then run
`npm install --prefix server`. Start both with `npm run dev`.

The root `.env` and `server/.env` have been created for this local setup. For a
fresh checkout, copy the corresponding `.env.example` files and generate a long,
random `JWT_SECRET` for the backend. Real `.env` files are ignored by Git.

| File          | Variables                                            | Purpose                                                                                                                   |
| ------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `server/.env` | `MONGODB_URL`                                        | Required for accounts, courses, and other stored data. Use a development database URI.                                    |
| `server/.env` | `JWT_SECRET`                                         | Signs login tokens. A random local value has already been generated.                                                      |
| `server/.env` | `FRONTEND_URL`                                       | Address used in password-reset emails. Defaults to `http://localhost:3000`; set the deployed frontend URL for production. |
| `server/.env` | `MAIL_HOST`, `MAIL_USER`, `MAIL_PASS`                | SMTP service for signup OTPs, password resets, contact messages, and notifications. Use an SMTP password or app password. |
| `server/.env` | `CLOUD_NAME`, `API_KEY`, `API_SECRET`, `FOLDER_NAME` | Cloudinary image and video uploads. The folder defaults to `BharatVidyapeeth`.                                            |
| `server/.env` | `RAZORPAY_KEY`, `RAZORPAY_SECRET`                    | Razorpay payments. Use test credentials for development.                                                                  |
| `.env`        | `REACT_APP_BASE_URL`                                 | Already set to `http://localhost:4000/api/v1`.                                                                            |
| `.env`        | `REACT_APP_RAZORPAY_KEY`                             | The same public key ID as backend `RAZORPAY_KEY`. Never place a secret key in frontend configuration.                     |

The backend health endpoint at `/` reports the database connection state. Without
MongoDB, the backend starts and database routes return HTTP 503. Without Razorpay
credentials, checkout returns HTTP 503 once the database is connected.

The backend development process reloads when `server/.env` changes. Restart the
frontend after changing the root `.env`.

Password-reset emails use `FRONTEND_URL` and contain a clickable link that expires
after one hour. Request a fresh email from `/forgot-password` after changing this
setting; emails already received keep their original links.

## Email delivery on Render

Render Free web services block outbound SMTP ports 25, 465, and 587, so Gmail SMTP
can time out even with a valid app password. Use an HTTPS email provider on Free:
<https://render.com/articles/can-i-send-email-over-smtp-from-render>.

The shared email sender supports Resend over HTTPS for password resets, signup
OTPs, contact messages, and notifications. In the backend service's environment,
set:

```dotenv
MAIL_PROVIDER=resend
RESEND_API_KEY=your_resend_api_key
MAIL_FROM="BharatVidyapeeth <noreply@your-verified-domain.com>"
FRONTEND_URL=https://your-frontend.vercel.app
```

Verify your sending domain in Resend and create an API key with sending access.
`MAIL_FROM` must use that verified domain; your Gmail app password is not a
Resend API key. Resend's `onboarding@resend.dev` testing sender can only send to
your own Resend account email, so it cannot handle signup or resets for all users.
See <https://resend.com/docs/api-reference/emails/send-email> and
<https://resend.com/docs/knowledge-base/403-error-resend-dev-domain>.

Save the Render environment and deploy the latest `main` commit. No SMTP settings
are needed when `MAIL_PROVIDER=resend`; existing local SMTP configuration can stay.
Never add `RESEND_API_KEY` to the frontend or commit it to Git.

To keep Gmail SMTP, use a paid Render web service and set `MAIL_PROVIDER=smtp`,
`MAIL_PORT=587`, and your existing `MAIL_HOST`, `MAIL_USER`, and `MAIL_PASS`.
Port 465 is also supported with implicit TLS selected automatically. SMTP has
bounded DNS, connection, greeting, and socket timeouts, and HTTPS sends time out
after 10 seconds. Provider acceptance is required before reporting email success.

The frontend allows up to 90 seconds for OTP and reset-email requests because an
idle Free backend can take about a minute to start. Other requests retain their
20-second timeout. Delivery failures appear on the reset form and can be retried;
an undelivered reset token is invalidated without deleting a newer concurrent one.
