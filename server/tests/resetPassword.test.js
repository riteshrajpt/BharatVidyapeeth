const { test } = require("node:test")
const assert = require("node:assert/strict")
const User = require("../models/User")
const { resetPasswordToken } = require("../controllers/resetPassword")

process.env.MAIL_PROVIDER = "resend"
process.env.RESEND_API_KEY = "fictional-key"
process.env.MAIL_FROM = "Learning <learn@example.com>"
process.env.FRONTEND_URL = "https://learning.example.com"

function setup(
  t,
  {
    email = "Learner+Course@Example.com",
    fail = false,
    newerRequest = false,
  } = {}
) {
  const state = {
    user: email ? { _id: "fixture-user", email } : null,
    calls: [],
    cleanups: [],
  }
  t.mock.method(console, "error", () => {})
  t.mock.method(User, "findOne", async (query) =>
    state.user && query.email.test(state.user.email) ? state.user : null
  )
  t.mock.method(User, "findOneAndUpdate", async (query, fields) => {
    assert.equal(query._id, state.user._id)
    Object.assign(state.user, fields)
    return state.user
  })
  t.mock.method(User, "updateOne", async (query, update) => {
    state.cleanups.push(query)
    if (state.user.token === query.token) {
      for (const field of Object.keys(update.$unset)) delete state.user[field]
    }
  })
  t.mock.method(globalThis, "fetch", async (url, options) => {
    state.calls.push(JSON.parse(options.body))
    if (newerRequest) state.user.token = "newer-request-token"
    return fail
      ? { ok: false, status: 403 }
      : { ok: true, json: async () => ({ id: "fixture-message" }) }
  })
  state.res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
  return state
}

test("reset email uses HTTPS, finds legacy mixed-case addresses, and links to the frontend", async (t) => {
  const state = setup(t)
  await resetPasswordToken(
    { body: { email: " learner+course@EXAMPLE.com " } },
    state.res
  )
  assert.equal(state.res.body.success, true)
  assert.equal(state.calls.length, 1)
  assert.equal(state.calls[0].to[0], "learner+course@example.com")
  assert.ok(
    state.calls[0].html.includes(
      `https://learning.example.com/update-password/${state.user.token}`
    )
  )
  assert.ok(state.user.resetPasswordExpires > Date.now())
  assert.ok(!JSON.stringify(state.res.body).includes(state.user.token))
})

test("delivery failure returns a useful status and invalidates the undelivered reset token", async (t) => {
  const state = setup(t, { fail: true })
  await resetPasswordToken(
    { body: { email: "learner+course@example.com" } },
    state.res
  )
  assert.equal(state.res.statusCode, 503)
  assert.equal(state.res.body.code, "RESET_EMAIL_UNAVAILABLE")
  assert.equal(state.user.token, undefined)
  assert.equal(state.user.resetPasswordExpires, undefined)
  assert.ok(!JSON.stringify(state.res.body).includes("fictional-key"))
})

test("failure cleanup preserves a newer concurrent reset request", async (t) => {
  const state = setup(t, { fail: true, newerRequest: true })
  await resetPasswordToken(
    { body: { email: "learner+course@example.com" } },
    state.res
  )
  assert.equal(state.res.statusCode, 503)
  assert.equal(state.user.token, "newer-request-token")
})

test("invalid email addresses do not create a token or send email", async (t) => {
  const state = setup(t)
  await resetPasswordToken({ body: { email: { $ne: null } } }, state.res)
  assert.equal(state.res.statusCode, 400)
  assert.equal(state.calls.length, 0)
  assert.equal(state.user.token, undefined)
})

test("email metacharacters match literally and cannot target another account", async (t) => {
  const state = setup(t, { email: "learnerXcourse@example.com" })
  await resetPasswordToken(
    { body: { email: "learner.course@example.com" } },
    state.res
  )
  assert.equal(state.res.statusCode, 404)
  assert.equal(state.calls.length, 0)
})
