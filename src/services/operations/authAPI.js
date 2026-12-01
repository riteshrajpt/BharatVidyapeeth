import { toast } from "react-hot-toast"

import { setLoading, setSignupData, setToken } from "../../slices/authSlice"
import { resetCart } from "../../slices/cartSlice"
import { setUser } from "../../slices/profileSlice"
import { apiConnector } from "../apiConnector"
import { endpoints } from "../apis"

const {
  SENDOTP_API,
  SIGNUP_API,
  LOGIN_API,
  RESETPASSTOKEN_API,
  RESETPASSWORD_API,
} = endpoints
const normalizeEmail = (value) => value.trim().toLowerCase()
// An idle Render Free service can take about a minute to start.
const emailRequestOptions = { timeout: 90000 }
function authError(error, fallback) {
  return {
    success: false,
    message:
      error.response?.data?.message ||
      (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT"
        ? "The request took too long. Please try again in a moment."
        : error.message || fallback),
    code: error.response?.data?.code || error.code,
  }
}
function requireSuccess(response, fallback) {
  if (!response?.data?.success)
    throw Object.assign(new Error(response?.data?.message || fallback), {
      code: response?.data?.code,
    })
  return response.data
}
function storeSession(data, dispatch) {
  if (!data.token || !data.user)
    throw new Error("Your account is ready. Please log in to continue.")
  const userImage =
    data.user.image ||
    `https://api.dicebear.com/5.x/initials/svg?seed=${encodeURIComponent(
      `${data.user.firstName} ${data.user.lastName}`
    )}`
  dispatch(setUser({ ...data.user, image: userImage }))
  localStorage.setItem("token", JSON.stringify(data.token))
  dispatch(setToken(data.token))
}

export function sendOtp(email, navigate) {
  return async (dispatch) => {
    const toastId = toast.loading("Sending your verification code…")
    dispatch(setLoading(true))
    try {
      requireSuccess(
        await apiConnector(
          "POST",
          SENDOTP_API,
          {
            email: normalizeEmail(email),
          },
          null,
          null,
          emailRequestOptions
        ),
        "We could not send your verification email."
      )
      toast.success(
        "Verification code sent. Use the latest email; it expires in 5 minutes."
      )
      navigate?.("/verify-email")
      return { success: true }
    } catch (error) {
      const result = authError(
        error,
        "We could not send your verification email. Please try again."
      )
      toast.error(result.message)
      return result
    } finally {
      dispatch(setLoading(false))
      toast.dismiss(toastId)
    }
  }
}

export function signUp(
  accountType,
  firstName,
  lastName,
  email,
  password,
  confirmPassword,
  otp,
  navigate
) {
  return async (dispatch) => {
    const toastId = toast.loading("Verifying your email…")
    dispatch(setLoading(true))
    try {
      const data = requireSuccess(
        await apiConnector("POST", SIGNUP_API, {
          accountType,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: normalizeEmail(email),
          password,
          confirmPassword,
          otp: String(otp).replace(/\s/g, ""),
        }),
        "We could not create your account."
      )
      storeSession(data, dispatch)
      dispatch(setSignupData(null))
      toast.success("Email verified. Welcome to your learning space!")
      navigate(
        data.user.accountType === "Instructor"
          ? "/dashboard/instructor"
          : "/dashboard/enrolled-courses"
      )
      return { success: true }
    } catch (error) {
      const result = authError(
        error,
        "We could not create your account. Please try again."
      )
      toast.error(result.message)
      // Keep signup details in memory so an invalid/expired code can be retried.
      return result
    } finally {
      dispatch(setLoading(false))
      toast.dismiss(toastId)
    }
  }
}

export function login(email, password, navigate, returnTo) {
  return async (dispatch) => {
    const toastId = toast.loading("Logging you in…")
    dispatch(setLoading(true))
    try {
      const data = requireSuccess(
        await apiConnector("POST", LOGIN_API, {
          email: normalizeEmail(email),
          password,
        }),
        "We could not log you in."
      )
      storeSession(data, dispatch)
      toast.success("Login successful")
      const destination =
        typeof returnTo === "string" &&
        returnTo.startsWith("/") &&
        !returnTo.startsWith("//")
          ? returnTo
          : "/dashboard/my-profile"
      navigate(destination)
      return { success: true }
    } catch (error) {
      const result = authError(
        error,
        "We could not log you in. Please try again."
      )
      toast.error(result.message)
      return result
    } finally {
      dispatch(setLoading(false))
      toast.dismiss(toastId)
    }
  }
}

export function getPasswordResetToken(email, setEmailSent) {
  return async (dispatch) => {
    const toastId = toast.loading("Sending your reset link…")
    dispatch(setLoading(true))
    try {
      requireSuccess(
        await apiConnector(
          "POST",
          RESETPASSTOKEN_API,
          {
            email: normalizeEmail(email),
          },
          null,
          null,
          emailRequestOptions
        ),
        "We couldn’t send your reset email."
      )

      toast.success("Reset Email Sent")
      setEmailSent(true)
      return { success: true }
    } catch (error) {
      const result = authError(
        error,
        "We couldn’t send your reset email. Please try again shortly."
      )
      toast.error(result.message)
      return result
    } finally {
      toast.dismiss(toastId)
      dispatch(setLoading(false))
    }
  }
}

export function resetPassword(password, confirmPassword, token, navigate) {
  return async (dispatch) => {
    const toastId = toast.loading("Loading...")
    dispatch(setLoading(true))
    try {
      const response = await apiConnector("POST", RESETPASSWORD_API, {
        password,
        confirmPassword,
        token,
      })

      console.log("RESETPASSWORD RESPONSE............", response)

      if (!response.data.success) {
        throw new Error(response.data.message)
      }

      toast.success("Password Reset Successfully")
      navigate("/login")
    } catch (error) {
      console.log("RESETPASSWORD ERROR............", error)
      toast.error("Failed To Reset Password")
    }
    toast.dismiss(toastId)
    dispatch(setLoading(false))
  }
}

export function logout(navigate) {
  return (dispatch) => {
    dispatch(setToken(null))
    dispatch(setUser(null))
    dispatch(resetCart())
    localStorage.removeItem("token")
    localStorage.removeItem("user")
    toast.success("Logged Out")
    navigate("/")
  }
}
