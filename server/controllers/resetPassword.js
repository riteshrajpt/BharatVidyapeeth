const User = require("../models/User")
const mailSender = require("../utils/mailSender")
const bcrypt = require("bcryptjs")
const crypto = require("crypto")
exports.resetPasswordToken = async (req, res) => {
  let issuedToken
  let userId
  try {
    const email =
      typeof req.body.email === "string"
        ? req.body.email.trim().toLowerCase()
        : ""
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res
        .status(400)
        .json({ success: false, message: "Enter a valid email address." })
    }
    const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const user = await User.findOne({
      email: new RegExp(`^${escapedEmail}$`, "i"),
    })
    if (!user) {
      return res.status(404).json({
        success: false,
        message:
          "An account with this email was not found. Please check the address.",
      })
    }
    const token = crypto.randomBytes(20).toString("hex")
    const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000"
    const url = new URL(`/update-password/${token}`, frontendUrl).toString()

    await User.findOneAndUpdate(
      { _id: user._id },
      {
        token: token,
        resetPasswordExpires: Date.now() + 3600000,
      },
      { new: true }
    )
    issuedToken = token
    userId = user._id

    await mailSender(
      email,
      "Password Reset",
      `To reset your password, open <a href="${url}">${url}</a>. This link expires in 1 hour.`
    )

    res.json({
      success: true,
      message:
        "Email Sent Successfully, Please Check Your Email to Continue Further",
    })
  } catch (error) {
    // Invalidate only this failed request, preserving any newer concurrent reset.
    if (issuedToken) {
      try {
        await User.updateOne(
          { _id: userId, token: issuedToken },
          {
            $unset: { token: "", resetPasswordExpires: "" },
          }
        )
      } catch {
        console.error(
          "Could not invalidate an undelivered password-reset token."
        )
      }
    }
    console.error("Password-reset email failed:", error.code || error.name)
    return res.status(503).json({
      success: false,
      code: "RESET_EMAIL_UNAVAILABLE",
      message: "We couldn’t send your reset email. Please try again shortly.",
    })
  }
}

exports.resetPassword = async (req, res) => {
  try {
    const { password, confirmPassword, token } = req.body

    if (confirmPassword !== password) {
      return res.json({
        success: false,
        message: "Password and Confirm Password Does not Match",
      })
    }
    const userDetails = await User.findOne({ token: token })
    if (!userDetails) {
      return res.json({
        success: false,
        message: "Token is Invalid",
      })
    }
    if (!(userDetails.resetPasswordExpires > Date.now())) {
      return res.status(403).json({
        success: false,
        message: `Token is Expired, Please Regenerate Your Token`,
      })
    }
    const encryptedPassword = await bcrypt.hash(password, 10)
    await User.findOneAndUpdate(
      { token: token },
      { password: encryptedPassword },
      { new: true }
    )
    res.json({
      success: true,
      message: `Password Reset Successful`,
    })
  } catch (error) {
    return res.json({
      error: error.message,
      success: false,
      message: `Some Error in Updating the Password`,
    })
  }
}
