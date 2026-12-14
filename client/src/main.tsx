import { registerServiceWorker } from "./pwa";
import { Workspace, isFinance } from "./features/finance/Workspace";
import { createRoot } from "react-dom/client";
import { ServiceStatus } from "./pages/ServiceStatus";
import { AuthForm, isForm } from "./pages/AuthForm";
import { Sessions } from "./pages/Sessions";
import { AccountLayout } from "./layouts/AccountLayout";
import "./style.css";
import { initializeTheme } from "./theme";
initializeTheme();
registerServiceWorker();
const path = location.pathname;
const token = new URLSearchParams(location.hash.slice(1)).get("token") || "";
if (token && ["/verify-email", "/reset-password"].includes(path))
  history.replaceState(null, "", path);
const view =
  path === "/" ? (
    <>
      <AuthForm path="/login" token="" />
      <footer>
        <ServiceStatus />
        <a href="/transactions">فتح الدفتر</a>
        <a href="/sessions">الجلسات النشطة</a>
      </footer>
    </>
  ) : isForm(path) ? (
    <AuthForm path={path} token={token} />
  ) : path === "/sessions" ? (
    <Sessions />
  ) : (
    <main>
      <h1>الصفحة غير موجودة</h1>
      <a href="/">الرئيسية</a>
    </main>
  );
createRoot(document.getElementById("root")!).render(
  isFinance(path) ? (
    <Workspace path={path} />
  ) : (
    <AccountLayout path={path}>{view}</AccountLayout>
  ),
);
