const bcrypt = require("bcryptjs")
const User = require("../models/User")
const OTP = require("../models/OTP")
const jwt = require("jsonwebtoken")
const crypto = require("crypto")
const mailSender = require("../utils/mailSender")
const { passwordUpdated } = require("../mail/templates/passwordUpdate")
const Profile = require("../models/Profile")
require("dotenv").config()

const OTP_LIFETIME_MS = 5 * 60 * 1000
const normalizeEmail = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : ""
const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
// Existing accounts may predate normalized email storage.
const emailQuery = (email) => ({
  email: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
})

function sendSession(res, user, status, message, profile) {
  const token = jwt.sign(
    {
      email: user.email,
      id: user._id,
      role: user.accountType,
      accountType: user.accountType,
    },
    process.env.JWT_SECRET,
    { expiresIn: "24h" }
  )
  const publicUser = user.toObject ? user.toObject() : { ...user }
  delete publicUser.password
  delete publicUser.token
  delete publicUser.resetPasswordExpires
  if (profile)
    publicUser.additionalDetails = profile.toObject
      ? profile.toObject()
      : profile
  return res
    .cookie("token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 24 * 60 * 60 * 1000,
    })
    .status(status)
    .json({ success: true, token, user: publicUser, message })
}

exports.signup = async (req, res) => {
  try {
    const { firstName, lastName, password, confirmPassword } = req.body
    const email = normalizeEmail(req.body.email)
    const accountType = req.body.accountType || "Student"
    const otp = String(req.body.otp ?? "").replace(/\s/g, "")
    if (
      !firstName?.trim?.() ||
      !lastName?.trim?.() ||
      !validEmail(email) ||
      typeof password !== "string" ||
      !password ||
      !confirmPassword
    ) {
      return res
        .status(400)
        .json({
          success: false,
          code: "INVALID_SIGNUP",
          message: "Please complete your name, email address, and password.",
        })
    }
    if (!["Student", "Instructor"].includes(accountType)) {
      return res
        .status(400)
        .json({
          success: false,
          code: "INVALID_ACCOUNT_TYPE",
          message: "Choose a learner or instructor account.",
        })
    }
    if (password !== confirmPassword) {
      return res
        .status(400)
        .json({
          success: false,
          code: "PASSWORD_MISMATCH",
          message: "Your passwords do not match. Please check them.",
        })
    }
    if (!/^\d{6}$/.test(otp)) {
      return res
        .status(400)
        .json({
          success: false,
          code: "INVALID_OTP",
          message:
            "Enter the 6-digit code from your latest verification email.",
        })
    }
    const query = emailQuery(email)
    if (await User.findOne(query)) {
      return res
        .status(409)
        .json({
          success: false,
          code: "ACCOUNT_EXISTS",
          message:
            "An account with this email already exists. Please log in instead.",
        })
    }
    const verification = await OTP.findOne(query).sort({
      createdAt: -1,
      _id: -1,
    })
    if (
      !verification ||
      Date.now() - new Date(verification.createdAt).getTime() >= OTP_LIFETIME_MS
    ) {
      return res
        .status(400)
        .json({
          success: false,
          code: "OTP_EXPIRED",
          message:
            "Your verification code has expired. Request a new code and try again.",
        })
    }
    if (otp !== verification.otp) {
      return res
        .status(400)
        .json({
          success: false,
          code: "INVALID_OTP",
          message:
            "That code does not match. Enter the code from your latest email, or request a new one.",
        })
    }
    const hashedPassword = await bcrypt.hash(password, 10)
    const profile = await Profile.create({
      gender: null,
      dateOfBirth: null,
      about: null,
      contactNumber: null,
    })
    const user = await User.create({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email,
      password: hashedPassword,
      accountType,
      approved: true,
      additionalDetails: profile._id,
      image: "",
    })
    await OTP.deleteMany(query)
    return sendSession(
      res,
      user,
      201,
      "Your email is verified and your account is ready.",
      profile
    )
  } catch (error) {
    console.error("Signup failed:", error.name, error.code || "")
    return res
      .status(500)
      .json({
        success: false,
        code: "SIGNUP_FAILED",
        message: "We could not create your account. Please try again.",
      })
  }
}

exports.login = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email)
    const { password } = req.body
    if (!validEmail(email) || typeof password !== "string" || !password) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Enter your email address and password.",
        })
    }
    const user = await User.findOne(emailQuery(email)).populate(
      "additionalDetails"
    )
    if (!user) {
      return res
        .status(401)
        .json({
          success: false,
          message:
            "This email is not registered yet. Please create an account first.",
        })
    }
    if (!(await bcrypt.compare(password, user.password))) {
      return res
        .status(401)
        .json({
          success: false,
          message:
            "The password is incorrect. Please try again or reset your password.",
        })
    }
    return sendSession(res, user, 200, "You are logged in.")
  } catch (error) {
    console.error("Login failed:", error.name, error.code || "")
    return res
      .status(500)
      .json({
        success: false,
        message: "We could not log you in. Please try again.",
      })
  }
}

exports.sendotp = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email)
    if (!validEmail(email)) {
      return res
        .status(400)
        .json({
          success: false,
          code: "INVALID_EMAIL",
          message: "Enter a valid email address.",
        })
    }
    if (await User.findOne(emailQuery(email))) {
      return res
        .status(409)
        .json({
          success: false,
          code: "ACCOUNT_EXISTS",
          message:
            "An account with this email already exists. Please log in instead.",
        })
    }
    const otp = crypto.randomInt(0, 1000000).toString().padStart(6, "0")
    // OTP's pre-save hook must deliver the email before this succeeds.
    await OTP.create({ email, otp })
    return res
      .status(200)
      .json({
        success: true,
        message:
          "Your verification code has been sent. It expires in 5 minutes.",
        expiresIn: OTP_LIFETIME_MS / 1000,
      })
  } catch (error) {
    console.error("Verification email failed:", error.name, error.code || "")
    return res
      .status(500)
      .json({
        success: false,
        code: "OTP_DELIVERY_FAILED",
        message: "We could not send your verification email. Please try again.",
      })
  }
}

// Controller for Changing Password
exports.changePassword = async (req, res) => {
  try {
    // Get user data from req.user
    const userDetails = await User.findById(req.user.id)

    // Get old password, new password, and confirm new password from req.body
    const { oldPassword, newPassword } = req.body

    // Validate old password
    const isPasswordMatch = await bcrypt.compare(
      oldPassword,
      userDetails.password
    )
    if (!isPasswordMatch) {
      // If old password does not match, return a 401 (Unauthorized) error
      return res
        .status(401)
        .json({ success: false, message: "The password is incorrect" })
    }

    // Update password
    const encryptedPassword = await bcrypt.hash(newPassword, 10)
    const updatedUserDetails = await User.findByIdAndUpdate(
      req.user.id,
      { password: encryptedPassword },
      { new: true }
    )

    // Send notification email
    try {
      const emailResponse = await mailSender(
        updatedUserDetails.email,
        "Password for your account has been updated",
        passwordUpdated(
          updatedUserDetails.email,
          `Password updated successfully for ${updatedUserDetails.firstName} ${updatedUserDetails.lastName}`
        )
      )
      console.log("Email sent successfully:", emailResponse.response)
    } catch (error) {
      // If there's an error sending the email, log the error and return a 500 (Internal Server Error) error
      console.error("Error occurred while sending email:", error)
      return res.status(500).json({
        success: false,
        message: "Error occurred while sending email",
        error: error.message,
      })
    }

    // Return success response
    return res
      .status(200)
      .json({ success: true, message: "Password updated successfully" })
  } catch (error) {
    // If there's an error updating the password, log the error and return a 500 (Internal Server Error) error
    console.error("Error occurred while updating password:", error)
    return res.status(500).json({
      success: false,
      message: "Error occurred while updating password",
      error: error.message,
    })
  }
}
