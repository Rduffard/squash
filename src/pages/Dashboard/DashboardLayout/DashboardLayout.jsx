import { useState } from "react";
import { Outlet } from "react-router-dom";
import { useAuth } from "../../../hooks/useAuth.js";
import WorkspaceLayout from "../../../work/WorkspaceLayout.jsx";
import DashboardNavigation, { AccountControls } from "./DashboardNavigation.jsx";

export default function DashboardLayout({ projects, onCreateProject, children }) {
  const { accountId } = useAuth();
  const preferenceScope = "explorer:" + accountId;
  const draftState = useState({});

  return <WorkspaceLayout preferenceScope={preferenceScope}
    navigation={onNavigate => <DashboardNavigation {...{ projects, onCreateProject, onNavigate, preferenceScope }} />}
    accountControls={onNavigate => <AccountControls onNavigate={onNavigate} />}>
    <Outlet context={draftState} />
    {children}
  </WorkspaceLayout>;
}
