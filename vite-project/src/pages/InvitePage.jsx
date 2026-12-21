import { useState } from "react";
import {
  Alert,
  Button,
  Link as MuiLink,
  Paper,
  Stack,
  Typography,
} from "@mui/material";
import { Link as RouterLink, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.js";

export default function InvitePage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const { user, acceptInvitation } = useAuth();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [accepting, setAccepting] = useState(false);

  async function accept() {
    setError("");
    setMessage("");
    setAccepting(true);
    try {
      const invitation = await acceptInvitation(token);
      setMessage(`Invitation accepted. You now have ${invitation.role.replace("_", " ")} access.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setAccepting(false);
    }
  }

  return (
    <Paper component="section" elevation={1} sx={{ maxWidth: 560, mx: "auto", my: 5, p: 4 }}>
      <Stack spacing={2}>
        <Typography variant="h4">Workspace invitation</Typography>
        {!token && <Alert severity="error">This invitation link is missing its token.</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        {message && <Alert severity="success">{message}</Alert>}
        {token && user ? (
          <>
            <Typography>
              Signed in as {user.email}. Accepting will attach this account to the invited scope.
            </Typography>
            <Button variant="contained" onClick={accept} disabled={accepting}>
              {accepting ? "Accepting..." : "Accept invitation"}
            </Button>
          </>
        ) : token ? (
          <>
            <Typography>
              Sign in with the invited email, or create an account using that email to accept.
            </Typography>
            <Button
              component={RouterLink}
              to={`/login?invite=${encodeURIComponent(token)}`}
              variant="contained"
            >
              Sign in
            </Button>
            <MuiLink component={RouterLink} to={`/signup?invite=${encodeURIComponent(token)}`}>
              Create an account
            </MuiLink>
          </>
        ) : null}
      </Stack>
    </Paper>
  );
}
