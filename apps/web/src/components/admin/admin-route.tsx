import { Navigate, Outlet } from "react-router";

import { useQuery } from "@tanstack/react-query";

import { QueryState } from "@/components/workspace/common";
import { queries } from "@/lib/query";

export function AdminRoute() {
  const subscription = useQuery(queries.subscription());
  if (!subscription.isSuccess)
    return (
      <QueryState
        loadingLabel="Checking your access"
        pending={subscription.isPending}
        error={subscription.error}
        retry={() => subscription.refetch()}
      />
    );
  if (subscription.data.subscription?.planId !== "admin")
    return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
