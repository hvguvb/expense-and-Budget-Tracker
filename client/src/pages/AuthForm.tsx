import { useState, type FormEvent } from "react";
import { api, friendlyError } from "../services/auth";
const pages = {
  "/restore": { title: "استعادة الحساب", action: "استعادة الحساب" },
  "/login": { title: "تسجيل الدخول", action: "دخول" },
  "/register": { title: "إنشاء حساب", action: "إنشاء الحساب" },
  "/forgot-password": {
    title: "نسيت كلمة المرور",
    action: "إرسال رابط إعادة التعيين",
  },
  "/reset-password": {
    title: "تعيين كلمة مرور جديدة",
    action: "حفظ كلمة المرور",
  },
  "/verify-email": { title: "تأكيد البريد الإلكتروني", action: "تأكيد البريد" },
  "/resend-verification": {
    title: "إعادة إرسال رابط التأكيد",
    action: "إرسال رابط التأكيد",
  },
} as const;
export function isForm(path: string): path is keyof typeof pages {
  return Object.hasOwn(pages, path);
}
export function AuthForm({
  path,
  token,
}: {
  path: keyof typeof pages;
  token: string;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const { title, action } = pages[path];
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const tokenPage = path === "/verify-email" || path === "/reset-password";
  const passwordPage =
    path === "/register" ||
    path === "/login" ||
    path === "/restore" ||
    path === "/reset-password";
  const missing = tokenPage && !token;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if (tokenPage) body.token = token;
    setBusy(true);
    setError("");
    try {
      await api(path, "POST", body);
      if (path === "/login") {
        location.assign("/dashboard");
        return;
      }
      setNotice(
        path === "/restore"
          ? "تمت استعادة الحساب. يمكنك تسجيل الدخول الآن."
          : path === "/verify-email"
            ? "تم تأكيد بريدك الإلكتروني."
            : path === "/reset-password"
              ? "تم تغيير كلمة المرور وإنهاء الجلسات السابقة."
              : "إذا كانت البيانات مؤهلة فستصلك رسالة على بريدك الإلكتروني.",
      );
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <h1>{title}</h1>
      <p className="intro">
        {path === "/login"
          ? "مرحباً بعودتك إلى دفتر الميزانية."
          : path === "/restore"
            ? "أدخل بريدك وكلمة مرورك لاستعادة حساب طُلب حذفه خلال مهلة السبعة أيام."
            : path === "/register"
              ? "سجّل بياناتك لإنشاء دفترك الخاص."
              : path === "/forgot-password" || path === "/resend-verification"
                ? "أدخل البريد الإلكتروني المرتبط بحسابك."
                : path === "/reset-password"
                  ? "اختر كلمة مرور جديدة لحسابك."
                  : "أكّد عنوان بريدك للمتابعة."}
      </p>
      {missing ? (
        <p role="alert">
          افتح الرابط المرسل إلى بريدك الإلكتروني لإكمال هذه الخطوة.
        </p>
      ) : notice ? (
        <p className="message" role="status">
          {notice}
        </p>
      ) : (
        <form onSubmit={submit}>
          {path === "/register" && (
            <label>
              الاسم
              <input name="name" autoComplete="name" required maxLength={100} />
            </label>
          )}
          {!tokenPage && (
            <label>
              البريد الإلكتروني
              <input
                dir="ltr"
                name="email"
                type="email"
                required
                autoComplete="email"
                maxLength={254}
              />
            </label>
          )}
          {passwordPage && (
            <div className="password-field">
              <label htmlFor="auth-password">
                {path === "/reset-password"
                  ? "كلمة المرور الجديدة"
                  : "كلمة المرور"}
              </label>
              <div className="password-box">
                <input
                  id="auth-password"
                  name="password"
                  dir="ltr"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    path === "/login" || path === "/restore"
                      ? "current-password"
                      : "new-password"
                  }
                  minLength={path === "/login" || path === "/restore" ? 1 : 12}
                  maxLength={128}
                  aria-describedby={
                    path === "/login" || path === "/restore"
                      ? undefined
                      : "password-help"
                  }
                  required
                />
                <button
                  className="visibility"
                  type="button"
                  aria-label={
                    showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"
                  }
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <span aria-hidden="true" className="eye" />
                </button>
              </div>
            </div>
          )}
          {passwordPage && path !== "/login" && path !== "/restore" && (
            <small id="password-help">استخدم ١٢ حرفاً على الأقل.</small>
          )}
          {error && <p role="alert">{error}</p>}
          {path === "/login" && (
            <a className="forgot" href="/forgot-password">
              نسيت كلمة المرور؟
            </a>
          )}
          <button disabled={busy}>{busy ? "جارٍ الإرسال…" : action}</button>
        </form>
      )}
      <nav className="account-links" aria-label="روابط الحساب">
        {path !== "/login" && <a href="/login">تسجيل الدخول</a>}
        {path === "/login" && (
          <>
            <a href="/register">إنشاء حساب</a>
            <a href="/restore">استعادة حساب محذوف</a>
          </>
        )}
        {["/verify-email", "/login", "/register"].includes(path) && (
          <a href="/resend-verification">إعادة إرسال رابط التأكيد</a>
        )}
        {path === "/reset-password" && (
          <a href="/forgot-password">طلب رابط جديد</a>
        )}
      </nav>
    </main>
  );
}
