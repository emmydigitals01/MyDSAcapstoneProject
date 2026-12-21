import { Alert, CircularProgress, Stack } from "@mui/material";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext.js";

export default function RequireAuth({ children }) {
  const { status, error } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return (
      <Stack alignItems="center" sx={{ py: 8 }}>
        <CircularProgress aria-label="Checking your session" />
      </Stack>
    );
  }
  if (status === "error") {
    return <Alert severity="error">{error}</Alert>;
  }
  if (status !== "signed-in") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return children;
}
