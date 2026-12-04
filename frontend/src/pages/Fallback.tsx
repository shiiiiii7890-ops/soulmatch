import { Suspense, lazy } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import type { OkOut } from "@/lib/types";

// Loaded only after the server confirms the URL segment, so none of it ships in the main bundle's path table.
const Panel = lazy(() => import("@/components/desk/Panel"));
const Blank = () => <div className="min-h-screen bg-ivory" />;

// Unknown URLs go back to the form, as before. A single-segment URL is first checked with the server, which is the
// only place that knows whether that segment is something special.
export default function Fallback() {
  const { pathname } = useLocation();
  const parts = pathname.split("/").filter(Boolean);
  const seg = parts.length === 1 ? parts[0] : "";
  const probe = useQuery({
    queryKey: ["gate", seg], queryFn: () => apiGet<OkOut>(`/gate/${encodeURIComponent(seg)}`), enabled: !!seg, retry: false, staleTime: Infinity,
  });
  if (!seg || probe.isError) return <Navigate to="/" replace />;
  if (!probe.data) return <Blank />;
  return <Suspense fallback={<Blank />}><Panel slug={seg} /></Suspense>;
}
