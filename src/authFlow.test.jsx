import "@testing-library/jest-dom"
import { configureStore } from "@reduxjs/toolkit"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast } from "react-hot-toast"
import { Provider } from "react-redux"
import { MemoryRouter, Route, Routes } from "react-router-dom"

import OpenRoute from "./components/core/Auth/OpenRoute"
import SignupForm from "./components/core/Auth/SignupForm"
import ForgotPassword from "./pages/ForgotPassword"
import VerifyEmail from "./pages/VerifyEmail"
import { apiConnector } from "./services/apiConnector"
import {
  getPasswordResetToken,
  login,
  sendOtp,
} from "./services/operations/authAPI"
import authReducer from "./slices/authSlice"
import profileReducer from "./slices/profileSlice"

jest.mock("./services/apiConnector", () => ({ apiConnector: jest.fn() }))
jest.mock("react-hot-toast", () => ({
  toast: {
    loading: jest.fn(() => "fixture-toast"),
    success: jest.fn(),
    error: jest.fn(),
    dismiss: jest.fn(),
  },
}))

const pending = {
  firstName: "Curious",
  lastName: "Learner",
  email: "learner@example.com",
  accountType: "Student",
  password: "fictional-password",
  confirmPassword: "fictional-password",
}
const session = (role) => ({
  data: {
    success: true,
    token: "fictional-auth-session",
    user: {
      _id: "fixture-user",
      firstName: "Curious",
      lastName: "Learner",
      email: pending.email,
      accountType: role,
      image: "/fixture-avatar.png",
    },
  },
})
function setup(path = "/verify-email", details = pending) {
  const store = configureStore({
    reducer: { auth: authReducer, profile: profileReducer },
    preloadedState: {
      auth: { signupData: details, token: null, loading: false },
    },
  })
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/verify-email"
            element={
              <OpenRoute>
                <VerifyEmail />
              </OpenRoute>
            }
          />
          <Route path="/signup" element={<SignupForm />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/login" element={<h1>Log in to your account</h1>} />
          <Route
            path="/dashboard/enrolled-courses"
            element={<h1>Learner workspace</h1>}
          />
          <Route
            path="/dashboard/instructor"
            element={<h1>Instructor workspace</h1>}
          />
          <Route
            path="/dashboard/my-profile"
            element={<h1>Account profile</h1>}
          />
        </Routes>
      </MemoryRouter>
    </Provider>
  )
  return store
}
function pasteCode(value = "012345") {
  fireEvent.paste(screen.getByLabelText("Please enter OTP character 1"), {
    clipboardData: { getData: () => value },
  })
}
beforeEach(() => {
  jest.clearAllMocks()
  localStorage.clear()
})

test("successful OTP verification signs a learner in and clears temporary signup passwords", async () => {
  apiConnector.mockResolvedValue(session("Student"))
  const store = setup()
  pasteCode("012 345")
  fireEvent.click(
    screen.getByRole("button", { name: "Verify and start learning" })
  )
  expect(
    await screen.findByRole("heading", { name: "Learner workspace" })
  ).toBeInTheDocument()
  expect(store.getState().auth.token).toBe("fictional-auth-session")
  expect(store.getState().auth.signupData).toBeNull()
  expect(localStorage.getItem("token")).toBe(
    JSON.stringify("fictional-auth-session")
  )
  expect(localStorage.getItem("signupData")).toBeNull()
  expect(apiConnector.mock.calls[0][2].otp).toBe("012345")
})

test("instructor verification opens the teaching workspace", async () => {
  apiConnector.mockResolvedValue(session("Instructor"))
  setup("/verify-email", { ...pending, accountType: "Instructor" })
  pasteCode()
  fireEvent.click(
    screen.getByRole("button", { name: "Verify and start learning" })
  )
  expect(
    await screen.findByRole("heading", { name: "Instructor workspace" })
  ).toBeInTheDocument()
})

test("invalid OTPs show the backend reason without losing signup details or redirecting", async () => {
  apiConnector.mockRejectedValue({
    response: {
      data: {
        code: "INVALID_OTP",
        message: "Use the code from your latest verification email.",
      },
    },
  })
  const store = setup()
  pasteCode()
  fireEvent.click(
    screen.getByRole("button", { name: "Verify and start learning" })
  )
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Use the code from your latest verification email."
  )
  expect(store.getState().auth.signupData).toEqual(pending)
  expect(store.getState().auth.token).toBeNull()
  expect(
    screen.getByRole("button", { name: "Verify and start learning" })
  ).toBeEnabled()
  expect(screen.getByLabelText("Please enter OTP character 1")).toHaveValue("0")
})

test("an expired OTP can be replaced with a newly requested code and retried", async () => {
  apiConnector
    .mockRejectedValueOnce({
      response: {
        data: {
          code: "OTP_EXPIRED",
          message: "Your code has expired. Request a new one.",
        },
      },
    })
    .mockResolvedValueOnce({ data: { success: true } })
    .mockResolvedValueOnce(session("Student"))
  setup()
  pasteCode()
  fireEvent.click(
    screen.getByRole("button", { name: "Verify and start learning" })
  )
  expect(await screen.findByRole("alert")).toHaveTextContent("expired")
  fireEvent.click(screen.getByRole("button", { name: "Send a new code" }))
  expect(await screen.findByRole("status")).toHaveTextContent(
    "A new code has been sent"
  )
  expect(
    screen.getByRole("button", { name: "Verify and start learning" })
  ).toBeDisabled()
  pasteCode("654321")
  fireEvent.click(
    screen.getByRole("button", { name: "Verify and start learning" })
  )
  expect(
    await screen.findByRole("heading", { name: "Learner workspace" })
  ).toBeInTheDocument()
})

test("duplicate-account errors offer login while keeping the verification page recoverable", async () => {
  apiConnector.mockRejectedValue({
    response: {
      data: {
        code: "ACCOUNT_EXISTS",
        message: "An account with this email already exists.",
      },
    },
  })
  setup()
  pasteCode()
  fireEvent.click(
    screen.getByRole("button", { name: "Verify and start learning" })
  )
  expect(
    await screen.findByRole("link", { name: "Go to log in" })
  ).toHaveAttribute("href", "/login")
})

test("OTP resend failures preserve the entered code and explain the delivery problem", async () => {
  apiConnector.mockRejectedValue({
    response: {
      data: {
        code: "OTP_DELIVERY_FAILED",
        message: "The verification email could not be sent.",
      },
    },
  })
  setup()
  pasteCode()
  fireEvent.click(screen.getByRole("button", { name: "Send a new code" }))
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "could not be sent"
  )
  expect(screen.getByLabelText("Please enter OTP character 1")).toHaveValue("0")
})

test("signup displays existing-account errors instead of a generic failure", async () => {
  apiConnector.mockRejectedValue({
    response: {
      data: {
        code: "ACCOUNT_EXISTS",
        message: "An account with this email already exists.",
      },
    },
  })
  setup("/signup", null)
  for (const [label, value] of [
    ["First name", "Curious"],
    ["Last name", "Learner"],
    ["Email address", "Learner@Example.com"],
    ["Create password", pending.password],
    ["Confirm password", pending.password],
  ])
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  fireEvent.click(screen.getByRole("button", { name: "Create my account" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("already exists")
  expect(
    screen.getByRole("link", { name: "Log in to your account" })
  ).toHaveAttribute("href", "/login")
  expect(apiConnector.mock.calls[0][2].email).toBe("learner@example.com")
})

test("login shows the actual server error and always finishes loading", async () => {
  apiConnector.mockRejectedValue({
    response: { data: { message: "The password is incorrect." } },
  })
  const actions = []
  const navigate = jest.fn()
  const result = await login(
    " Learner@Example.com ",
    "fictional-password",
    navigate
  )((action) => actions.push(action))
  expect(result.success).toBe(false)
  expect(toast.error).toHaveBeenCalledWith("The password is incorrect.")
  expect(navigate).not.toHaveBeenCalled()
  expect(actions.at(-1)).toEqual({ type: "auth/setLoading", payload: false })
  expect(apiConnector.mock.calls[0][2].email).toBe("learner@example.com")
})

test("resending an OTP without a navigation callback does not become a false failure", async () => {
  apiConnector.mockResolvedValue({ data: { success: true } })
  expect(await sendOtp(pending.email)(jest.fn())).toEqual({ success: true })
})

test("verification never submits an incomplete OTP", async () => {
  setup()
  pasteCode("123")
  expect(
    screen.getByRole("button", { name: "Verify and start learning" })
  ).toBeDisabled()
  await waitFor(() => expect(apiConnector).not.toHaveBeenCalled())
})

test("reset-email requests allow cold starts and show success only after delivery acceptance", async () => {
  apiConnector.mockResolvedValue({ data: { success: true } })
  const sent = jest.fn()
  const result = await getPasswordResetToken(
    " Learner@Example.com ",
    sent
  )(jest.fn())
  expect(result.success).toBe(true)
  expect(sent).toHaveBeenCalledWith(true)
  expect(apiConnector.mock.calls[0][2].email).toBe("learner@example.com")
  expect(apiConnector.mock.calls[0][5].timeout).toBeGreaterThan(60000)
})

test("reset-email failure explains the server reason and allows retry from the form", async () => {
  apiConnector
    .mockRejectedValueOnce({
      response: {
        data: {
          message:
            "We couldn’t send your reset email. Please try again shortly.",
        },
      },
    })
    .mockResolvedValueOnce({ data: { success: true } })
  const store = setup("/forgot-password", null)
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "learner@example.com" },
  })
  fireEvent.click(screen.getByRole("button", { name: "Send reset link" }))
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "couldn’t send your reset email"
  )
  expect(store.getState().auth.loading).toBe(false)
  fireEvent.click(screen.getByRole("button", { name: "Send reset link" }))
  expect(
    await screen.findByRole("heading", { name: "Check your inbox." })
  ).toBeInTheDocument()
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

test("network timeouts never mark the reset email as sent and always release loading", async () => {
  apiConnector.mockRejectedValue({
    code: "ECONNABORTED",
    message: "timeout of 90000ms exceeded",
  })
  const sent = jest.fn()
  const actions = []
  const result = await getPasswordResetToken(
    "learner@example.com",
    sent
  )((action) => actions.push(action))
  expect(result.message).toBe(
    "The request took too long. Please try again in a moment."
  )
  expect(sent).not.toHaveBeenCalled()
  expect(actions.at(-1).payload).toBe(false)
})
