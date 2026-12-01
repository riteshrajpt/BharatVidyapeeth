const { test } = require("node:test")
const assert = require("node:assert/strict")
const { createMailSender } = require("../utils/mailSender")

const smtp = {
  MAIL_HOST: "smtp.example.com",
  MAIL_USER: "sender@example.com",
  MAIL_PASS: "fictional-password",
}
const resend = {
  MAIL_PROVIDER: "resend",
  RESEND_API_KEY: "fictional-key",
  MAIL_FROM: "Learning <learn@example.com>",
}
const recipient = "learner@example.com"

test("SMTP rejection reaches the OTP controller instead of returning an error as success", async (t) => {
  const rejection = Object.assign(new Error("fixture provider failure"), {
    code: "EAUTH",
  })
  t.mock.method(console, "error", () => {})
  const mailSender = createMailSender({
    env: smtp,
    createTransport: () => ({
      sendMail: async () => {
        throw rejection
      },
    }),
  })
  await assert.rejects(
    mailSender(
      "learner@example.com",
      "Verification fixture",
      "<p>Test fixture</p>"
    ),
    (error) => error === rejection
  )
})

test("successful email delivery returns the provider's acceptance information", async (t) => {
  const receipt = {
    accepted: ["learner@example.com"],
    response: "fixture accepted",
  }
  t.mock.method(console, "log", () => {})
  const mailSender = createMailSender({
    env: smtp,
    createTransport: (options) => {
      assert.equal(options.port, 587)
      assert.equal(options.secure, false)
      assert.ok(options.connectionTimeout < 20000)
      assert.ok(options.greetingTimeout < 20000)
      assert.ok(options.socketTimeout < 20000)
      return {
        sendMail: async () => receipt,
      }
    },
  })
  assert.equal(
    await mailSender(
      "learner@example.com",
      "Verification fixture",
      "<p>Test fixture</p>"
    ),
    receipt
  )
})

test("SMTP port 465 enables implicit TLS", async () => {
  const send = createMailSender({
    env: { ...smtp, MAIL_PORT: "465" },
    createTransport: (options) => {
      assert.equal(options.secure, true)
      return { sendMail: async () => ({ accepted: [recipient] }) }
    },
  })
  await send(recipient, "Verification", "fixture")
})

test("HTTPS email bypasses SMTP and returns the OTP acceptance contract", async () => {
  const send = createMailSender({
    env: resend,
    createTransport: () => {
      throw new Error("SMTP must not be used")
    },
    fetch: async (url, options) => {
      assert.equal(url, "https://api.resend.com/emails")
      assert.equal(options.headers.Authorization, "Bearer fictional-key")
      assert.equal(options.method, "POST")
      assert.ok(options.signal instanceof AbortSignal)
      assert.deepEqual(JSON.parse(options.body), {
        from: resend.MAIL_FROM,
        to: [recipient],
        subject: "Verification",
        html: "<p>fixture</p>",
      })
      return { ok: true, json: async () => ({ id: "fixture-message" }) }
    },
  })
  assert.deepEqual(await send(recipient, "Verification", "<p>fixture</p>"), {
    accepted: [recipient],
    messageId: "fixture-message",
    response: "Accepted",
  })
})

test("a configured Resend key selects HTTPS without changing existing SMTP settings", async () => {
  const send = createMailSender({
    env: { ...resend, MAIL_PROVIDER: "" },
    fetch: async () => ({
      ok: true,
      json: async () => ({ id: "fixture-message" }),
    }),
  })
  assert.equal(
    (await send(recipient, "Verification", "fixture")).messageId,
    "fixture-message"
  )
})

test("a missing verified sender fails immediately without a network call", async (t) => {
  t.mock.method(console, "error", () => {})
  const send = createMailSender({
    env: { ...resend, MAIL_FROM: "" },
    fetch: async () => {
      throw new Error("must not call provider")
    },
  })
  await assert.rejects(send(recipient, "Verification", "fixture"), {
    code: "EMAIL_CONFIG",
  })
})

test("provider rejection never falls back to SMTP or reports success", async (t) => {
  t.mock.method(console, "error", () => {})
  const send = createMailSender({
    env: resend,
    fetch: async () => ({ ok: false, status: 403 }),
    createTransport: () => {
      throw new Error("must not fall back")
    },
  })
  await assert.rejects(send(recipient, "Verification", "fixture"), {
    code: "EMAIL_PROVIDER_REJECTED",
  })
})

test("HTTPS timeouts propagate as delivery failures", async (t) => {
  t.mock.method(console, "error", () => {})
  const send = createMailSender({
    env: resend,
    fetch: async () => {
      throw new DOMException("Timed out", "TimeoutError")
    },
  })
  await assert.rejects(send(recipient, "Verification", "fixture"), {
    code: "EMAIL_TIMEOUT",
  })
})

test("SMTP rejection of every recipient is a failure", async (t) => {
  t.mock.method(console, "error", () => {})
  const send = createMailSender({
    env: smtp,
    createTransport: () => ({
      sendMail: async () => ({ accepted: [], rejected: [recipient] }),
    }),
  })
  await assert.rejects(send(recipient, "Verification", "fixture"), {
    code: "EMAIL_PROVIDER_REJECTED",
  })
})
