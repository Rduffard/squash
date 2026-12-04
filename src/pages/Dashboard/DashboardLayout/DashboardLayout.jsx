import { useState } from "react";
import { Outlet, useMatch } from "react-router-dom";
import WorkspaceLayout from "../../../work/WorkspaceLayout.jsx";
import DashboardNavigation from "./DashboardNavigation.jsx";

export default function DashboardLayout() {
  const projectWorkspace = useMatch("/dashboard/work/:projectId?");
  const draftState = useState({});
  if (projectWorkspace) return <Outlet context={draftState} />;

  return <WorkspaceLayout applicationLinks={onNavigate => <DashboardNavigation onNavigate={onNavigate} />}>
    <Outlet />
  </WorkspaceLayout>;
}
