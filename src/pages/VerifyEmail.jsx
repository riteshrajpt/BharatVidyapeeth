import { useEffect, useState } from "react"
import { FiMail } from "react-icons/fi"
import OtpInput from "react-otp-input"
import { useDispatch, useSelector } from "react-redux"
import { Link, useNavigate } from "react-router-dom"

import AuthCard from "../components/core/Auth/AuthCard"
import { sendOtp, signUp } from "../services/operations/authAPI"

export default function VerifyEmail() {
  const [otp, setOtp] = useState("")
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState("")
  const { signupData, loading, token } = useSelector((state) => state.auth)
  const navigate = useNavigate()
  const dispatch = useDispatch()
  useEffect(() => {
    if (!signupData && !token) navigate("/signup", { replace: true })
  }, [signupData, token, navigate])
  if (!signupData) return null
  const updateOtp = (value) => {
    setOtp(String(value).replace(/\D/g, "").slice(0, 6))
    setError(null)
  }
  const submit = async (event) => {
    event.preventDefault()
    if (loading || !/^\d{6}$/.test(otp)) return
    const {
      accountType,
      firstName,
      lastName,
      email,
      password,
      confirmPassword,
    } = signupData
    const result = await dispatch(
      signUp(
        accountType,
        firstName,
        lastName,
        email,
        password,
        confirmPassword,
        otp,
        navigate
      )
    )
    if (!result.success) setError(result)
  }
  const resend = async () => {
    setError(null)
    setNotice("")
    const result = await dispatch(sendOtp(signupData.email))
    if (result.success) {
      setOtp("")
      setNotice(
        "A new code has been sent. Use the code from your latest email."
      )
    } else setError(result)
  }
  return (
    <AuthCard
      icon={FiMail}
      eyebrow="ONE LAST LITTLE STEP"
      title="Your inbox has the key."
      description={`Enter the 6-digit verification code we sent to ${signupData.email}. Codes expire in 5 minutes.`}
      backTo="/signup"
      backLabel="Change my signup details"
    >
      <form className="auth-form" onSubmit={submit}>
        <OtpInput
          value={otp}
          onChange={updateOtp}
          numInputs={6}
          inputType="tel"
          containerStyle="otp-inputs"
          renderInput={(props, index) => (
            <input
              {...props}
              required
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              aria-invalid={!!error}
              aria-describedby={error ? "otp-feedback" : undefined}
              onPaste={(event) => {
                event.preventDefault()
                updateOtp(event.clipboardData.getData("text"))
              }}
              onChange={(event) => {
                if (event.target.value.length > 1) updateOtp(event.target.value)
                else props.onChange(event)
              }}
            />
          )}
        />
        {error && (
          <div className="form-error" id="otp-feedback" role="alert">
            {error.message}
            {error.code === "ACCOUNT_EXISTS" && (
              <>
                {" "}
                <Link className="text-link" to="/login">
                  Go to log in
                </Link>
              </>
            )}
          </div>
        )}
        {notice && (
          <p className="form-feedback" role="status">
            {notice}
          </p>
        )}
        <button
          className="button button-primary button-full"
          disabled={loading || !/^\d{6}$/.test(otp)}
          aria-busy={loading}
          type="submit"
        >
          {loading ? "Verifying your email…" : "Verify and start learning"}
        </button>
      </form>
      <div className="otp-actions">
        <span>Didn’t get the code?</span>
        <button
          className="text-link"
          type="button"
          disabled={loading}
          onClick={resend}
        >
          Send a new code
        </button>
      </div>
    </AuthCard>
  )
}
