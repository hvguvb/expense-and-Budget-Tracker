import { useState } from "react";
import { financeFile, friendlyError } from "../../services/auth";
import { finance, type Entry, type Run } from "./data";

export function Receipt({
  entry,
  busy,
  run,
  updated,
}: {
  entry: Entry;
  busy: boolean;
  run: Run;
  updated: (entry: Entry) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  async function open() {
    setError("");
    try {
      const response = await financeFile("/receipts/" + entry.id);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = entry.receipt?.filename ?? "receipt";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(friendlyError(e));
    }
  }
  return (
    <section aria-label="الإيصال">
      <h3>الإيصال</h3>
      {entry.receipt ? (
        <p>
          إيصال مرفق: <bdi>{entry.receipt.filename}</bdi>
        </p>
      ) : (
        <p>لا يوجد إيصال مرفق.</p>
      )}
      <div className="tools">
        {entry.receipt && (
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => void open()}
          >
            تنزيل الإيصال
          </button>
        )}
        {entry.receipt && (
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={async () => {
              if (confirm("حذف الإيصال؟"))
                await run(async () => {
                  const next = await finance<Entry>(
                    "/receipts/" + entry.id,
                    "DELETE",
                    { version: entry.version },
                  );
                  updated(next);
                }, "تم حذف الإيصال.");
            }}
          >
            حذف الإيصال
          </button>
        )}
      </div>
      <label>
        {" "}
        {entry.receipt ? "استبدال الإيصال" : "إرفاق إيصال"}
        <input
          type="file"
          accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setError("");
          }}
        />
      </label>
      <small>JPG أو PNG أو WebP أو PDF، حتى 5 ميغابايت.</small>
      <button
        type="button"
        disabled={!file || busy}
        onClick={async () => {
          if (!file) return;
          if (file.size > 5 * 1024 * 1024) {
            setError("حجم الملف يتجاوز 5 ميغابايت.");
            return;
          }
          if (
            await run(async () => {
              const params = new URLSearchParams({
                filename: file.name,
                version: String(entry.version),
              });
              const response = await financeFile(
                "/receipts/" + entry.id + "?" + params,
                "POST",
                file,
              );
              updated((await response.json()) as Entry);
            }, "تم حفظ الإيصال.")
          )
            setFile(null);
        }}
      >
        رفع الإيصال
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
