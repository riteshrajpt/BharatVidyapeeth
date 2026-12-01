const nodemailer = require("nodemailer")

function emailError(code, message) {
  return Object.assign(new Error(message), { code })
}

// Dependencies can be replaced in tests without sending real email.
function createMailSender({
  env = process.env,
  fetch = globalThis.fetch,
  createTransport = nodemailer.createTransport,
} = {}) {
  return async (email, title, body) => {
    const provider = (
      env.MAIL_PROVIDER || (env.RESEND_API_KEY ? "resend" : "smtp")
    )
      .trim()
      .toLowerCase()
    try {
      if (provider === "resend") {
        if (!env.RESEND_API_KEY || !env.MAIL_FROM) {
          throw emailError(
            "EMAIL_CONFIG",
            "Set RESEND_API_KEY and a verified MAIL_FROM sender for HTTPS email delivery."
          )
        }
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            from: env.MAIL_FROM,
            to: [email],
            subject: title,
            html: body,
          }),
        })
        // Never expose provider responses containing recipient or credential details.
        if (!response.ok) {
          throw emailError(
            "EMAIL_PROVIDER_REJECTED",
            `Resend rejected the email (HTTP ${response.status}). Check its API key, verified sender, and sending limits.`
          )
        }
        const receipt = await response.json()
        if (!receipt.id) {
          throw emailError(
            "EMAIL_PROVIDER_REJECTED",
            "Resend did not accept the email."
          )
        }
        // Keep the acceptance contract used by signup's OTP model.
        return {
          accepted: [email],
          messageId: receipt.id,
          response: "Accepted",
        }
      }
      if (provider !== "smtp") {
        throw emailError(
          "EMAIL_CONFIG",
          "MAIL_PROVIDER must be smtp or resend."
        )
      }
      if (!env.MAIL_HOST || !env.MAIL_USER || !env.MAIL_PASS) {
        throw emailError(
          "EMAIL_CONFIG",
          "Configure MAIL_HOST, MAIL_USER, and MAIL_PASS for SMTP."
        )
      }
      const port = Number(env.MAIL_PORT || 587)
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw emailError("EMAIL_CONFIG", "MAIL_PORT must be a valid SMTP port.")
      }
      const transporter = createTransport({
        host: env.MAIL_HOST,
        port,
        secure: port === 465,
        auth: { user: env.MAIL_USER, pass: env.MAIL_PASS },
        dnsTimeout: 5000,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 10000,
      })
      const receipt = await transporter.sendMail({
        from:
          env.MAIL_FROM ||
          `"BharatVidyapeeth | Bharat Bhavana Innovations" <${env.MAIL_USER}>`,
        to: email,
        subject: title,
        html: body,
      })
      if (!receipt?.accepted?.length) {
        throw emailError(
          "EMAIL_PROVIDER_REJECTED",
          "SMTP did not accept the email."
        )
      }
      return receipt
    } catch (error) {
      if (["TimeoutError", "AbortError"].includes(error.name)) {
        error = emailError("EMAIL_TIMEOUT", "The email provider timed out.")
      }
      // Log configuration errors safely; never log bodies, passwords, or reset links.
      console.error(
        "Email delivery failed:",
        provider,
        error.code || error.name
      )
      if (error.code === "EMAIL_CONFIG") console.error(error.message)
      if (provider === "smtp" && error.code === "ETIMEDOUT" && env.RENDER) {
        console.error(
          "Render Free blocks SMTP ports. Configure Resend HTTPS delivery or use a paid service with SMTP port 465/587."
        )
      }
      throw error
    }
  }
}

module.exports = (...args) => createMailSender()(...args)
module.exports.createMailSender = createMailSender
