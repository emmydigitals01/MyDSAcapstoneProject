import { useState } from "react";
import {
  Alert,
  Button,
  Link as MuiLink,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";

export default function AuthPage({ mode }) {
  const isSignup = mode === "signup";
  const { signIn, signUp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get("invite") ?? "";
  const returnLocation = location.state?.from;
  const returnPath = returnLocation
    ? `${returnLocation.pathname}${returnLocation.search ?? ""}${returnLocation.hash ?? ""}`
    : "/workspace";
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    const formData = new FormData(event.currentTarget);
    try {
      if (isSignup) {
        await signUp({
          username: formData.get("username"),
          email: formData.get("email"),
          password: formData.get("password"),
          ...(inviteToken ? { inviteToken } : {}),
        });
        navigate(returnPath, { replace: true });
      } else {
        await signIn({
          identifier: formData.get("identifier"),
          password: formData.get("password"),
        });
        navigate(
          inviteToken
            ? `/invite?token=${encodeURIComponent(inviteToken)}`
            : returnPath,
          { replace: true },
        );
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Paper component="section" elevation={1} sx={{ maxWidth: 480, mx: "auto", my: 5, p: 4 }}>
      <Stack component="form" spacing={2} onSubmit={submit}>
        <Typography variant="h4">
          {isSignup ? "Create your account" : "Sign in"}
        </Typography>
        <Typography color="text.secondary">
          One account lets you attend events and manage workspaces you own or join.
        </Typography>
        {inviteToken && (
          <Alert severity="info">
            This account will be linked to the workspace invitation if the invite email matches.
          </Alert>
        )}
        {error && <Alert severity="error">{error}</Alert>}
        {isSignup ? (
          <>
            <TextField
              name="username"
              label="Username"
              autoComplete="username"
              required
              slotProps={{
                htmlInput: {
                  minLength: 3,
                  maxLength: 32,
                  pattern: "[a-zA-Z0-9][a-zA-Z0-9._\\-]{2,31}",
                },
              }}
            />
            <TextField
              name="email"
              type="email"
              label="Email"
              autoComplete="email"
              required
            />
          </>
        ) : (
          <TextField
            name="identifier"
            label="Username or email"
            autoComplete="username"
            required
          />
        )}
        <TextField
          name="password"
          type="password"
          label="Password"
          autoComplete={isSignup ? "new-password" : "current-password"}
          required
          slotProps={{ htmlInput: { minLength: isSignup ? 8 : undefined } }}
        />
        <Button type="submit" variant="contained" disabled={submitting}>
          {submitting ? "Please wait..." : isSignup ? "Create account" : "Sign in"}
        </Button>
        <Typography>
          {isSignup ? "Already registered? " : "New here? "}
          <MuiLink
            component={RouterLink}
            to={`${isSignup ? "/login" : "/signup"}${inviteToken ? `?invite=${encodeURIComponent(inviteToken)}` : ""}`}
          >
            {isSignup ? "Sign in" : "Create an account"}
          </MuiLink>
        </Typography>
      </Stack>
    </Paper>
  );
}
