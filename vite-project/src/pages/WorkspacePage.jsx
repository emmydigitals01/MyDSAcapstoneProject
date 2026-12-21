import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useAuth } from "../auth/AuthContext.js";
import {
  createWorkspaceInvite,
  listWorkspaceInvites,
  listWorkspaceMembers,
  revokeInvite,
  revokeWorkspaceMember,
} from "../lib/api.js";

function readableRole(role) {
  return role.replaceAll("_", " ");
}

export default function WorkspacePage() {
  const {
    user,
    session,
    workspaces,
    switchContext,
  } = useAuth();
  const activeMembership = useMemo(
    () => workspaces.find((membership) =>
      membership.workspaceId === session?.activeWorkspaceId &&
      membership.eventId === session?.activeEventId,
    ) ?? workspaces[0] ?? null,
    [workspaces, session],
  );
  const [workspaceData, setWorkspaceData] = useState({
    workspaceId: null,
    members: [],
    invites: [],
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [scopeSelection, setScopeSelection] = useState(null);

  const canInvite = ["owner", "co_organizer"].includes(activeMembership?.role);
  const canManageWorkspace = activeMembership?.eventId === null &&
    ["owner", "co_organizer"].includes(activeMembership?.role);
  const inviteScope = scopeSelection?.membershipId === activeMembership?.membershipId
    ? scopeSelection.scope
    : activeMembership?.eventId
      ? "event"
      : "workspace";
  const members = workspaceData.workspaceId === activeMembership?.id
    ? workspaceData.members
    : [];
  const invites = workspaceData.workspaceId === activeMembership?.id
    ? workspaceData.invites
    : [];

  const loadWorkspaceData = useCallback(async () => {
    if (!activeMembership || !canManageWorkspace) {
      return;
    }
    try {
      const [nextMembers, nextInvites] = await Promise.all([
        listWorkspaceMembers(activeMembership.id),
        listWorkspaceInvites(activeMembership.id),
      ]);
      setWorkspaceData({
        workspaceId: activeMembership.id,
        members: nextMembers,
        invites: nextInvites,
      });
      setError("");
    } catch (requestError) {
      setError(requestError.message);
    }
  }, [activeMembership, canManageWorkspace]);

  useEffect(() => {
    let active = true;
    if (!activeMembership || !canManageWorkspace) return undefined;
    Promise.all([
      listWorkspaceMembers(activeMembership.id),
      listWorkspaceInvites(activeMembership.id),
    ]).then(
      ([nextMembers, nextInvites]) => {
        if (!active) return;
        setWorkspaceData({
          workspaceId: activeMembership.id,
          members: nextMembers,
          invites: nextInvites,
        });
        setError("");
      },
      (requestError) => {
        if (active) setError(requestError.message);
      },
    );
    return () => {
      active = false;
    };
  }, [activeMembership, canManageWorkspace]);

  async function changeWorkspace(event) {
    const membership = workspaces.find((item) => item.membershipId === event.target.value);
    if (!membership) return;
    setError("");
    try {
      await switchContext({
        workspaceId: membership.id,
        eventId: membership.eventId,
      });
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function sendInvite(event) {
    event.preventDefault();
    if (!activeMembership) return;
    setBusy(true);
    setError("");
    setNotice("");
    setInviteLink("");
    const form = event.currentTarget;
    const data = new FormData(form);
    const scope = data.get("scope");
    const membershipExpiry = data.get("membershipExpiresAt");
    try {
      const result = await createWorkspaceInvite(activeMembership.id, {
        email: data.get("email"),
        role: data.get("role"),
        scope,
        ...(scope === "event" ? { eventId: data.get("eventId") } : {}),
        ...(membershipExpiry
          ? { membershipExpiresAt: new Date(membershipExpiry).toISOString() }
          : {}),
      });
      setInviteLink(new URL(result.acceptPath, window.location.origin).toString());
      setNotice("Invitation created. Copy and share this one-time link; it will not be shown again.");
      form.reset();
      await loadWorkspaceData();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setNotice("Invitation link copied.");
    } catch (copyError) {
      setError(`Could not copy the link: ${copyError.message}`);
    }
  }

  async function removeMember(membershipId) {
    setError("");
    try {
      await revokeWorkspaceMember(activeMembership.id, membershipId);
      setNotice("Membership revoked.");
      await loadWorkspaceData();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function removeInvite(inviteId) {
    setError("");
    try {
      await revokeInvite(inviteId);
      setNotice("Invitation revoked.");
      await loadWorkspaceData();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (!activeMembership) {
    return (
      <Alert severity="info">
        This account has no active workspace memberships. Check with the person who invited you.
      </Alert>
    );
  }

  return (
    <Stack spacing={3} sx={{ py: 3 }}>
      <Paper sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Typography variant="h4">Account and workspace</Typography>
          <Typography color="text.secondary">
            Signed in as {user.username} ({user.email})
          </Typography>
          <FormControl>
            <InputLabel id="workspace-context-label">Active workspace / event</InputLabel>
            <Select
              labelId="workspace-context-label"
              label="Active workspace / event"
              value={activeMembership.membershipId}
              onChange={changeWorkspace}
            >
              {workspaces.map((membership) => (
                <MenuItem key={membership.membershipId} value={membership.membershipId}>
                  {membership.name} — {readableRole(membership.role)}
                  {membership.eventId ? ` · event ${membership.eventId}` : ""}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Typography>
            Active role: {readableRole(activeMembership.role)}
            {activeMembership.expiresAt
              ? ` · access expires ${new Date(activeMembership.expiresAt).toLocaleString()}`
              : ""}
          </Typography>
        </Stack>
      </Paper>

      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      {canInvite ? (
        <Paper component="form" onSubmit={sendInvite} sx={{ p: 3 }}>
          <Stack spacing={2}>
            <Typography variant="h5">Invite a collaborator</Typography>
            <Typography color="text.secondary">
              The invite token is stored as a hash. Copy this one-time link and send it to the invited email.
            </Typography>
            <TextField name="email" type="email" label="Invitee email" required />
            <TextField
              name="role"
              select
              label="Role"
              defaultValue={activeMembership.role === "owner" ? "co_organizer" : "staff"}
            >
              {activeMembership.role === "owner" && (
                <MenuItem value="co_organizer">Co-organizer</MenuItem>
              )}
              <MenuItem value="staff">Staff</MenuItem>
            </TextField>
            <TextField
              name="scope"
              select
              label="Scope"
              value={inviteScope}
              onChange={(event) => setScopeSelection({
                membershipId: activeMembership.membershipId,
                scope: event.target.value,
              })}
              disabled={Boolean(activeMembership.eventId)}
            >
              {activeMembership.role === "owner" && (
                <MenuItem value="workspace">Workspace</MenuItem>
              )}
              <MenuItem value="event">Single event</MenuItem>
            </TextField>
            {activeMembership.eventId ? (
              <TextField
                label="Event ID"
                name="eventId"
                value={activeMembership.eventId}
                InputProps={{ readOnly: true }}
              />
            ) : (
              <TextField
                name="eventId"
                label="Event ID (required for event scope)"
                helperText="Leave blank for a workspace-scoped invitation."
              />
            )}
            <TextField
              name="membershipExpiresAt"
              type="datetime-local"
              label="Optional event access expiry"
              InputLabelProps={{ shrink: true }}
              disabled={inviteScope !== "event"}
            />
            <Button type="submit" variant="contained" disabled={busy}>
              {busy ? "Creating..." : "Create invitation"}
            </Button>
            {inviteLink && (
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                <TextField value={inviteLink} label="One-time invite link" fullWidth InputProps={{ readOnly: true }} />
                <Button type="button" onClick={copyInviteLink}>Copy link</Button>
              </Stack>
            )}
          </Stack>
        </Paper>
      ) : (
        <Alert severity="info">
          Workspace and event management controls depend on your active membership.
        </Alert>
      )}

      {canManageWorkspace && (
        <Paper sx={{ p: 3 }}>
          <Stack spacing={2}>
            <Typography variant="h5">Workspace members</Typography>
            {members.map((membership) => (
              <Stack
                key={membership.id}
                direction={{ xs: "column", sm: "row" }}
                justifyContent="space-between"
                alignItems={{ sm: "center" }}
                spacing={1}
              >
                <Typography>
                  {membership.user?.username ?? membership.userId} · {readableRole(membership.role)}
                  {membership.eventId ? ` · event ${membership.eventId}` : ""}
                  {membership.status !== "active" ? ` · ${membership.status}` : ""}
                </Typography>
                {membership.role !== "owner" && membership.status === "active" && (
                  <Button color="error" onClick={() => removeMember(membership.id)}>
                    Revoke access
                  </Button>
                )}
              </Stack>
            ))}
            <Typography variant="h5" sx={{ pt: 2 }}>Invitations</Typography>
            {invites.map((invite) => (
              <Stack
                key={invite.id}
                direction={{ xs: "column", sm: "row" }}
                justifyContent="space-between"
                alignItems={{ sm: "center" }}
                spacing={1}
              >
                <Typography>
                  {invite.email} · {readableRole(invite.role)} · {invite.status}
                  {invite.eventId ? ` · event ${invite.eventId}` : ""}
                </Typography>
                {invite.status === "pending" && (
                  <Button color="error" onClick={() => removeInvite(invite.id)}>
                    Revoke invite
                  </Button>
                )}
              </Stack>
            ))}
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}
