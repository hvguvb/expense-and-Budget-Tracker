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
  ) : path === "/account-deleted" ? (
    <main>
      <h1>تم طلب حذف الحساب</h1>
      <p>
        {new URLSearchParams(location.search).get("recovery") === "1"
          ? "يمكنك استعادة حسابك خلال ٧ أيام من طلب الحذف باستخدام بريدك وكلمة مرورك. بعد ذلك يُحذف نهائياً."
          : new URLSearchParams(location.search).get("pending") === "1"
            ? "تم طلب الحذف الفوري وإنهاء جلساتك. لا يزال حذف بعض البيانات أو المرفقات قيد المعالجة وستُعاد المحاولة تلقائياً."
            : "تم حذف حسابك نهائياً."}
      </p>
      {new URLSearchParams(location.search).get("recovery") === "1" && (
        <a href="/restore">استعادة الحساب</a>
      )}
      <p>
        <a href="/login">تسجيل الدخول</a>
      </p>
    </main>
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
