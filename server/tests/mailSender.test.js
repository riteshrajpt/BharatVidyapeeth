const { test } = require("node:test")
const assert = require("node:assert/strict")
const nodemailer = require("nodemailer")
const mailSender = require("../utils/mailSender")

test("SMTP rejection reaches the OTP controller instead of returning an error as success", async (t) => {
  const rejection = Object.assign(new Error("fixture provider failure"), {
    code: "EAUTH",
  })
  t.mock.method(console, "error", () => {})
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async () => {
      throw rejection
    },
  }))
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
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async () => receipt,
  }))
  assert.equal(
    await mailSender(
      "learner@example.com",
      "Verification fixture",
      "<p>Test fixture</p>"
    ),
    receipt
  )
})
