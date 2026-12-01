const { test } = require("node:test")
const assert = require("node:assert/strict")
const bcrypt = require("bcryptjs")
const jwt = require("jsonwebtoken")
const crypto = require("crypto")
process.env.JWT_SECRET =
  "isolated-auth-regression-test-secret-never-for-deployment"
const User = require("../models/User")
const OTP = require("../models/OTP")
const Profile = require("../models/Profile")
const auth = require("../controllers/Auth")

const email = "learner+course@example.com"
const password = "fictional-learning-password"
const signup = {
  firstName: " Curious ",
  lastName: " Learner ",
  email,
  password,
  confirmPassword: password,
  otp: "012345",
}
function matches(query, value) {
  return query.email instanceof RegExp
    ? query.email.test(value)
    : query.email === value
}
function response() {
  return {
    statusCode: 200,
    cookies: {},
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
    cookie(name, value, options) {
      this.cookies[name] = { value, options }
      return this
    },
  }
}
function setup(t, { users = [], otps = [], deliveryError } = {}) {
  const state = { users: [...users], otps: [...otps], profiles: [] }
  t.mock.method(User, "findOne", (query) => {
    const user = state.users.find((row) => matches(query, row.email)) || null
    const request = Promise.resolve(user)
    request.populate = async () => user
    return request
  })
  t.mock.method(User, "create", async (body) => {
    const user = { _id: `fixture-user-${state.users.length + 1}`, ...body }
    state.users.push(user)
    return user
  })
  t.mock.method(Profile, "create", async (body) => {
    const profile = {
      _id: `fixture-profile-${state.profiles.length + 1}`,
      ...body,
    }
    state.profiles.push(profile)
    return profile
  })
  t.mock.method(OTP, "findOne", (query) => ({
    sort: async () =>
      state.otps
        .filter((row) => matches(query, row.email))
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] ||
      null,
  }))
  t.mock.method(OTP, "create", async (body) => {
    if (deliveryError) throw deliveryError
    const record = {
      ...body,
      createdAt: new Date(),
      _id: `fixture-otp-${state.otps.length + 1}`,
    }
    state.otps.push(record)
    return record
  })
  t.mock.method(OTP, "deleteMany", async (query) => {
    const before = state.otps.length
    state.otps = state.otps.filter((row) => !matches(query, row.email))
    return { deletedCount: before - state.otps.length }
  })
  t.mock.method(console, "error", () => {})
  return state
}

test("OTP generation preserves leading zeroes and never returns the code to the browser", async (t) => {
  const state = setup(t)
  t.mock.method(crypto, "randomInt", () => 12345)
  const res = response()
  await auth.sendotp({ body: { email: `  ${email.toUpperCase()}  ` } }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.expiresIn, 300)
  assert.equal(state.otps[0].email, email)
  assert.equal(state.otps[0].otp, "012345")
  assert.equal(Object.hasOwn(res.body, "otp"), false)
})

test("email delivery failures cannot be reported as successful OTP delivery", async (t) => {
  const state = setup(t, {
    deliveryError: Object.assign(new Error("fixture SMTP failure"), {
      code: "EAUTH",
    }),
  })
  const res = response()
  await auth.sendotp({ body: { email } }, res)
  assert.equal(res.statusCode, 500)
  assert.equal(res.body.code, "OTP_DELIVERY_FAILED")
  assert.equal(state.otps.length, 0)
})

test("existing mixed-case email addresses cannot be registered again", async (t) => {
  setup(t, { users: [{ email: email.toUpperCase() }] })
  const res = response()
  await auth.sendotp({ body: { email } }, res)
  assert.equal(res.statusCode, 409)
  assert.equal(res.body.code, "ACCOUNT_EXISTS")
})

test("invalid email addresses are rejected before sending an OTP", async (t) => {
  const state = setup(t)
  const res = response()
  await auth.sendotp({ body: { email: "invalid-email" } }, res)
  assert.equal(res.statusCode, 400)
  assert.equal(state.otps.length, 0)
})

test("learner verification creates a hashed account, consumes the code, and returns a login session", async (t) => {
  const state = setup(t, {
    otps: [{ email, otp: "012345", createdAt: new Date() }],
  })
  const res = response()
  await auth.signup(
    { body: { ...signup, email: email.toUpperCase(), otp: "012 345" } },
    res
  )
  assert.equal(res.statusCode, 201)
  assert.equal(res.body.user.accountType, "Student")
  assert.equal(res.body.user.email, email)
  assert.equal(res.body.user.firstName, "Curious")
  assert.equal(res.body.user.additionalDetails._id, state.profiles[0]._id)
  assert.equal(Object.hasOwn(res.body.user, "password"), false)
  assert.equal(await bcrypt.compare(password, state.users[0].password), true)
  const claims = jwt.verify(res.body.token, process.env.JWT_SECRET)
  assert.equal(claims.accountType, "Student")
  assert.equal(claims.id, state.users[0]._id)
  assert.equal(res.cookies.token.options.httpOnly, true)
  assert.equal(state.otps.length, 0)
})

test("instructors can verify and receive their own account role", async (t) => {
  setup(t, { otps: [{ email, otp: "012345", createdAt: new Date() }] })
  const res = response()
  await auth.signup({ body: { ...signup, accountType: "Instructor" } }, res)
  assert.equal(res.statusCode, 201)
  assert.equal(
    jwt.verify(res.body.token, process.env.JWT_SECRET).accountType,
    "Instructor"
  )
})

test("incorrect OTPs do not create users or profiles", async (t) => {
  const state = setup(t, {
    otps: [{ email, otp: "012345", createdAt: new Date() }],
  })
  const res = response()
  await auth.signup({ body: { ...signup, otp: "999999" } }, res)
  assert.equal(res.body.code, "INVALID_OTP")
  assert.equal(state.users.length, 0)
  assert.equal(state.profiles.length, 0)
  assert.equal(state.otps.length, 1)
})

test("expired OTPs are rejected even before MongoDB removes the expired row", async (t) => {
  const state = setup(t, {
    otps: [{ email, otp: "012345", createdAt: new Date(Date.now() - 301000) }],
  })
  const res = response()
  await auth.signup({ body: signup }, res)
  assert.equal(res.body.code, "OTP_EXPIRED")
  assert.equal(state.users.length, 0)
})

test("missing OTPs explain that a new verification code is required", async (t) => {
  setup(t)
  const res = response()
  await auth.signup({ body: signup }, res)
  assert.equal(res.body.code, "OTP_EXPIRED")
})

test("after resending, only the newest verification email is accepted", async (t) => {
  setup(t, {
    otps: [
      { email, otp: "012345", createdAt: new Date(Date.now() - 10000) },
      { email, otp: "654321", createdAt: new Date() },
    ],
  })
  const res = response()
  await auth.signup({ body: signup }, res)
  assert.equal(res.body.code, "INVALID_OTP")
})

test("public signup cannot create administrator accounts", async (t) => {
  const state = setup(t)
  const res = response()
  await auth.signup({ body: { ...signup, accountType: "Admin" } }, res)
  assert.equal(res.body.code, "INVALID_ACCOUNT_TYPE")
  assert.equal(state.users.length, 0)
})

test("a mismatched confirmation password cannot consume a verification code", async (t) => {
  const state = setup(t, {
    otps: [{ email, otp: "012345", createdAt: new Date() }],
  })
  const res = response()
  await auth.signup(
    { body: { ...signup, confirmPassword: "different-fixture-password" } },
    res
  )
  assert.equal(res.body.code, "PASSWORD_MISMATCH")
  assert.equal(state.otps.length, 1)
})

test("login finds legacy mixed-case accounts without exposing passwords or reset tokens", async (t) => {
  const user = {
    _id: "fixture-user",
    email: email.toUpperCase(),
    firstName: "Curious",
    lastName: "Learner",
    accountType: "Student",
    password: await bcrypt.hash(password, 10),
    token: "fixture-reset-token",
    resetPasswordExpires: new Date(),
  }
  setup(t, { users: [user] })
  const res = response()
  await auth.login({ body: { email: ` ${email} `, password } }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(
    jwt.verify(res.body.token, process.env.JWT_SECRET).accountType,
    "Student"
  )
  for (const key of ["password", "token", "resetPasswordExpires"])
    assert.equal(Object.hasOwn(res.body.user, key), false)
  assert.equal(await bcrypt.compare(password, user.password), true)
})

test("email lookup escapes punctuation rather than matching a different account", async (t) => {
  setup(t, { users: [{ email: "learnercourse@example.com" }] })
  const res = response()
  await auth.login({ body: { email, password } }, res)
  assert.equal(res.statusCode, 401)
  assert.match(res.body.message, /not registered/i)
})

test("wrong passwords are rejected without issuing a session", async (t) => {
  setup(t, { users: [{ email, password: await bcrypt.hash(password, 10) }] })
  const res = response()
  await auth.login({ body: { email, password: "wrong-fixture-password" } }, res)
  assert.equal(res.statusCode, 401)
  assert.match(res.body.message, /incorrect/)
  assert.equal(Object.hasOwn(res.body, "token"), false)
})
