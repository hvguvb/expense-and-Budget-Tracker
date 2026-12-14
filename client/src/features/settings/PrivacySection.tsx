import { useState, type FormEvent } from "react";
import { api, downloadFinance, friendlyError } from "../../services/auth";

export function PrivacySection({ userId }: { userId: string }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [recoverable, setRecoverable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function download() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await downloadFinance("/account/export", "budget-tracker-data.json");
      setNotice("بدأ تنزيل نسخة بياناتك. احتفظ بها في مكان آمن.");
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove(event: FormEvent) {
    event.preventDefault();
    if (busy || !reviewing || confirmation !== "حذف حسابي" || !password) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result: { cleanupPending: boolean } = await api(
        "/account",
        "DELETE",
        { password, confirmation, recoverable, expectedUserId: userId },
        false,
        true,
      );
      try {
        localStorage.removeItem("tracker-period-" + userId);
        localStorage.removeItem("tracker-change-" + userId);
      } catch {
        /* Storage is optional. */
      }
      location.replace(
        recoverable
          ? "/account-deleted?recovery=1"
          : result.cleanupPending
            ? "/account-deleted?pending=1"
            : "/account-deleted",
      );
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  }
  return (
    <section className="privacy-section" aria-labelledby="privacy-title">
      <h2 id="privacy-title">الخصوصية وبيانات الحساب</h2>
      <p>
        نزّل نسخة من بياناتك بصيغة JSON، بما فيها المرفقات، قبل حذف الحساب إن
        أردت الاحتفاظ بها.
      </p>
      <button
        type="button"
        className="quiet"
        disabled={busy}
        onClick={() => void download()}
      >
        تنزيل بياناتي
      </button>
      <h3>حذف الحساب</h3>
      <ul>
        <li>
          ستنتهي جميع جلساتك ولن تتمكن من استخدام الحساب أثناء انتظار الحذف.
        </li>
        <li>
          سيُحذف ملفك وبياناتك المالية، بما فيها المعاملات والميزانيات والأهداف
          والديون والتصنيفات والتنبيهات والمرفقات.
        </li>
        <li>
          عند انتهاء مهلة الاستعادة، أو عند اختيار الحذف الفوري، يصبح الحذف
          نهائياً ولا يمكن استرجاع البيانات.
        </li>
      </ul>
      <form onSubmit={remove}>
        <label className="check">
          <input
            type="checkbox"
            disabled={busy || reviewing}
            checked={recoverable}
            onChange={(e) => setRecoverable(e.target.checked)}
          />{" "}
          السماح باستعادة الحساب خلال ٧ أيام قبل الحذف النهائي
        </label>
        <p>
          {recoverable
            ? "يمكنك الاستعادة ببريدك وكلمة مرورك خلال ٧ أيام من طلب الحذف."
            : "سيبدأ الحذف النهائي فوراً دون مهلة استعادة."}
        </p>
        <label>
          كلمة المرور الحالية
          <input
            type="password"
            autoComplete="current-password"
            disabled={busy || reviewing}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {reviewing ? (
          <>
            <p>
              تأكيد أخير:{" "}
              {recoverable
                ? "سيُعلّق حسابك لمدة ٧ أيام قبل حذفه نهائياً."
                : "سيبدأ حذف حسابك نهائياً فوراً دون مهلة استعادة."}
            </p>
            <label>
              اكتب «حذف حسابي» للتأكيد
              <input
                value={confirmation}
                required
                disabled={busy}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => {
                setReviewing(false);
                setConfirmation("");
                setError("");
              }}
            >
              رجوع وتعديل
            </button>
            <button
              disabled={busy || !password || confirmation !== "حذف حسابي"}
            >
              {busy ? "جارٍ التنفيذ…" : "تأكيد حذف الحساب"}
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy || !password}
            onClick={() => {
              setError("");
              setReviewing(true);
            }}
          >
            مراجعة طلب الحذف
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
      </form>
    </section>
  );
}
