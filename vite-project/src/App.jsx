import { useState } from "react";
import {
  Alert,
  AppBar,
  Box,
  Button,
  Container,
  Toolbar,
  Typography,
} from "@mui/material";
import { Link as RouterLink, Route, Routes, useNavigate } from "react-router-dom";
import { useAuth } from "./auth/AuthContext.js";
import RequireAuth from "./auth/RequireAuth.jsx";
import AuthPage from "./pages/AuthPage.jsx";
import InvitePage from "./pages/InvitePage.jsx";
import TicketsPage from "./pages/TicketsPage.jsx";
import WorkspacePage from "./pages/WorkspacePage.jsx";
import OrganizerPage from "./pages/OrganizerPage.jsx";
import CheckinPage from "./pages/CheckinPage.jsx";
import Home from "./Home.jsx";
import EventsPage from "./EventsPage.jsx";

function App() {
  const { user, status, error, signOut } = useAuth();
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();

  async function logout() {
    setLogoutError("");
    try {
      await signOut();
      navigate("/login");
    } catch (requestError) {
      setLogoutError(requestError.message);
    }
  }

  return (
    <>
      <AppBar position="static">
        <Toolbar>
          <Typography
            variant="h6"
            component={RouterLink}
            to="/"
            color="inherit"
            sx={{ textDecoration: "none", flexGrow: 1 }}
          >
            Event Hub
          </Typography>
          {user ? (
            <>
              <Button color="inherit" component={RouterLink} to="/tickets">
                Tickets
              </Button>
              <Button color="inherit" component={RouterLink} to="/organizer">
                Organizer
              </Button>
              <Button color="inherit" component={RouterLink} to="/checkin">
                Check-in
              </Button>
              <Button color="inherit" component={RouterLink} to="/workspace">
                Workspace
              </Button>
              <Button color="inherit" onClick={logout}>Sign out</Button>
            </>
          ) : status === "signed-out" ? (
            <>
              <Button color="inherit" component={RouterLink} to="/login">
                Sign in
              </Button>
              <Button color="inherit" component={RouterLink} to="/signup">
                Create account
              </Button>
            </>
          ) : null}
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg">
        {error && <Alert severity="warning" sx={{ mt: 2 }}>{error}</Alert>}
        {logoutError && <Alert severity="error" sx={{ mt: 2 }}>{logoutError}</Alert>}
        <Box component="main" sx={{ py: 2 }}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/events/:id" element={<EventsPage />} />
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/signup" element={<AuthPage mode="signup" />} />
            <Route path="/invite" element={<InvitePage />} />
            <Route
              path="/workspace"
              element={
                <RequireAuth>
                  <WorkspacePage />
                </RequireAuth>
              }
            />
            <Route
              path="/tickets"
              element={
                <RequireAuth>
                  <TicketsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/organizer"
              element={
                <RequireAuth>
                  <OrganizerPage />
                </RequireAuth>
              }
            />
            <Route
              path="/checkin"
              element={
                <RequireAuth>
                  <CheckinPage />
                </RequireAuth>
              }
            />
            <Route path="*" element={<Typography variant="h6">Page not found</Typography>} />
          </Routes>
        </Box>
      </Container>
    </>
  );
}

export default App;
