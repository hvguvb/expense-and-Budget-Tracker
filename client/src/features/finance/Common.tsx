import { Feedback } from "./feedback";
import { useContext, useId, useRef, useEffect, type ReactNode } from "react";
import type { Category } from "./data";
export function Modal({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const feedback = useContext(Feedback);
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const d = ref.current!;
    const focus = document.activeElement;
    d.showModal();
    return () => {
      d.close();
      if (focus instanceof HTMLElement) focus.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header className="dialog-head">
        <h2 id={id}>{title}</h2>
        <button
          className="quiet"
          disabled={busy}
          onClick={close}
          aria-label="إغلاق"
        >
          ×
        </button>
      </header>
      {feedback && <p role="alert">{feedback}</p>}
      {children}
    </dialog>
  );
}
export function Choices({ options }: { options: Record<string, string> }) {
  return (
    <>
      {Object.entries(options).map(([k, n]) => (
        <option key={k} value={k}>
          {n}
        </option>
      ))}
    </>
  );
}
export function Tag({ c }: { c?: Category | undefined }) {
  return c ? (
    <span className="category-tag" style={{ borderInlineStartColor: c.color }}>
      <span aria-hidden="true">{c.icon}</span> {c.nameArabic}
    </span>
  ) : (
    <>—</>
  );
}
export function CategoryOptions({ list }: { list: Category[] }) {
  return (
    <>
      {list.map((c) => (
        <option key={c._id} value={c._id} style={{ color: c.color }}>
          {c.icon} {c.nameArabic}
          {c.isArchived ? " (مؤرشف)" : ""}
        </option>
      ))}
    </>
  );
}
export function Money({
  amount,
  currency,
}: {
  amount: string;
  currency: string;
}) {
  const [whole, fraction] = amount.split(".");
  return (
    <bdi className="money">
      {whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
      {fraction ? "." + fraction : ""} <small>{currency}</small>
    </bdi>
  );
}
