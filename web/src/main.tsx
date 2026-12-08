import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import { auth } from "./lib/api";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Frameworks from "./pages/Frameworks";
import FrameworkDetail from "./pages/FrameworkDetail";
import Documents from "./pages/Documents";
import Tasks from "./pages/Tasks";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";
import Monitoring from "./pages/Monitoring";
import DomainDetail from "./pages/DomainDetail";
import QuickScan from "./pages/QuickScan";
import PublicLayout from "./components/PublicLayout";
import Home from "./pages/public/Home";
import Tools from "./pages/public/Tools";
import ToolPage from "./pages/public/ToolPage";
import Pricing from "./pages/public/Pricing";

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

function Protected() {
  return auth.token ? <Layout /> : <Navigate to="/login" replace />;
}
function PublicOnly({ children }: { children: React.ReactElement }) {
  return auth.token ? <Navigate to="/dashboard" replace /> : children;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<PublicOnly><Login mode="login" /></PublicOnly>} />
          <Route path="/signup" element={<PublicOnly><Login mode="register" /></PublicOnly>} />
          <Route element={<PublicLayout />}>
            <Route index element={<Home />} />
            <Route path="tools" element={<Tools />} />
            <Route path="tools/:slug" element={<ToolPage />} />
            <Route path="pricing" element={<Pricing />} />
          </Route>
          <Route element={<Protected />}>
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="frameworks" element={<Frameworks />} />
            <Route path="frameworks/:id" element={<FrameworkDetail />} />
            <Route path="documents" element={<Documents />} />
            <Route path="tasks" element={<Tasks />} />
            <Route path="reports" element={<Reports />} />
            <Route path="monitoring" element={<Monitoring />} />
            <Route path="monitoring/:id" element={<DomainDetail />} />
            <Route path="scan" element={<QuickScan />} />
            <Route path="settings" element={<Settings />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
