import { Money } from "../finance/Common";
import type { Summary } from "./data";

export function CurrencyBalances({
  report,
  choose,
  busy,
}: {
  report: Summary;
  choose: (currency: string) => void;
  busy: boolean;
}) {
  const balances = report.balances.some(
    (row) => row.currency === report.currency,
  )
    ? report.balances
    : [
        ...report.balances,
        { currency: report.currency, balance: report.balance },
      ];
  return (
    <section className="currency-balances" aria-label="أرصدتك حسب العملة">
      <h2>أرصدتك حسب العملة</h2>
      <div className="currency-cards">
        {balances.map((row) => (
          <button
            key={row.currency}
            className="currency-card"
            aria-pressed={row.currency === report.currency}
            disabled={busy}
            onClick={() => choose(row.currency)}
          >
            <Money amount={row.balance} currency={row.currency} />
          </button>
        ))}
      </div>
      <p>اختر رصيداً لعرض دخله ومصروفاته وتعديل معاملاته أدناه.</p>
    </section>
  );
}
