import type { ReactNode } from "react";
import ledger from "../assets/ledger.jpg";
import { ThemeToggle } from "../theme";
export function AccountLayout({
  children,
  path,
}: {
  children: ReactNode;
  path: string;
}) {
  const login = path === "/login" || path === "/";
  return (
    <>
      <header className="masthead">
        <a className="brand" href="/">
          <span className="book" aria-hidden="true" />
          <span>دفتر الميزانية</span>
        </a>
        <div className="header-action">
          <ThemeToggle />
          {login && <span>جديد هنا؟</span>}
          <a href={login ? "/register" : "/"}>
            {login ? "إنشاء حساب" : "الرئيسية"}
          </a>
        </div>
      </header>
      <div className="spread">
        <aside className="cover">
          <div className="cover-content">
            <h2>
              دفتر ميزانيتك <em>الشخصي.</em>
            </h2>
            <p>مساحتك الخاصة لإدارة حسابك المالي.</p>
            <div className="art">
              <img src={ledger} alt="" width="1672" height="941" />
            </div>
          </div>
        </aside>
        <section className="paper" aria-label="الحساب">
          {children}
        </section>
      </div>
    </>
  );
}
