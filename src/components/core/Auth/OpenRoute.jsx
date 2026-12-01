// This will prevent authenticated users from accessing this route
import { useSelector } from "react-redux"
import { Navigate, useLocation } from "react-router-dom"

import { LoadingState } from "../../Common/PageState"

function OpenRoute({ children }) {
  const { token, loading } = useSelector((state) => state.auth)
  const { user } = useSelector((state) => state.profile)
  const location = useLocation()

  // Let signup/login finish choosing their destination before redirecting.
  if (token && loading)
    return <LoadingState message="Opening your learning space…" />

  if (token === null) {
    return children
  } else {
    const requested = location.state?.from
    const returnTo =
      typeof requested === "string" &&
      requested.startsWith("/") &&
      !requested.startsWith("//")
        ? requested
        : null
    const destination =
      returnTo ||
      (location.pathname === "/verify-email"
        ? user?.accountType === "Instructor"
          ? "/dashboard/instructor"
          : "/dashboard/enrolled-courses"
        : "/dashboard/my-profile")
    return <Navigate to={destination} replace />
  }
}

export default OpenRoute
