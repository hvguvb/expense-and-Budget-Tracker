import { useState } from "react";
import { finance, type Category, type Actions } from "./data";
import { Modal, Tag } from "./Common";
export function CategoriesPage({ data, run, busy }: Actions) {
  const [type, setType] = useState<"expense" | "income">("expense"),
    [edit, setEdit] = useState<Category | "new" | null>(null);
  const row = typeof edit === "object" ? edit : null;
  const list = data.categories.filter((c) => c.type === type);
  async function move(index: number, delta: number) {
    const a = list[index]!,
      b = list[index + delta]!;
    const pair = delta < 0 ? [a, b] : [b, a];
    await run(() =>
      finance("/categories/reorder", "POST", {
        items: pair.map((c) => ({ id: c._id, version: c.__v })),
      }),
    );
  }
  return (
    <>
      <div className="page-title">
        <h1>التصنيفات</h1>
        <button onClick={() => setEdit("new")}>+ إضافة تصنيف</button>
      </div>
      <label>
        نوع التصنيف
        <select
          value={type}
          onChange={(e) => setType(e.target.value as typeof type)}
        >
          <option value="expense">مصروف</option>
          <option value="income">دخل</option>
        </select>
      </label>
      <ul className="category-list">
        {list.map((c, i) => (
          <li key={c._id}>
            <div>
              <Tag c={c} />{" "}
              <small>
                {c.isDefault ? "أساسي" : "مخصص"}
                {c.isArchived ? " · مؤرشف" : ""}
              </small>
            </div>
            <div className="tools">
              {!c.isDefault && (
                <>
                  <button className="quiet" onClick={() => setEdit(c)}>
                    تعديل
                  </button>
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm("حذف التصنيف؟ سيؤرشف إذا كان مرتبطاً بمعاملات.")
                      )
                        void run(() =>
                          finance("/categories/" + c._id, "DELETE", {
                            version: c.__v,
                          }),
                        );
                    }}
                  >
                    حذف
                  </button>
                </>
              )}
              <button
                aria-label={"تقديم " + c.nameArabic}
                className="quiet"
                disabled={busy || i === 0}
                onClick={() => move(i, -1)}
              >
                ↑
              </button>
              <button
                aria-label={"تأخير " + c.nameArabic}
                className="quiet"
                disabled={busy || i === list.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
            </div>
          </li>
        ))}
      </ul>
      {edit && (
        <Modal
          title={row ? "تعديل التصنيف" : "إضافة تصنيف"}
          close={() => setEdit(null)}
          busy={busy}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget));
              if (
                row &&
                !row.isArchived &&
                f.isArchived === "on" &&
                !confirm("أرشفة التصنيف؟")
              )
                return;
              if (
                await run(
                  () =>
                    finance(
                      "/categories" + (row ? "/" + row._id : ""),
                      row ? "PUT" : "POST",
                      row
                        ? {
                            ...f,
                            version: row.__v,
                            isArchived: f.isArchived === "on",
                          }
                        : { ...f, type },
                    ),
                  "تم حفظ التصنيف.",
                )
              )
                setEdit(null);
            }}
          >
            <label>
              الاسم بالعربية
              <input
                name="nameArabic"
                required
                maxLength={80}
                defaultValue={row?.nameArabic}
              />
            </label>
            <div className="two">
              <label>
                الرمز
                <input
                  name="icon"
                  maxLength={40}
                  required
                  defaultValue={row?.icon ?? "◆"}
                />
              </label>
              <label>
                اللون
                <input
                  type="color"
                  name="color"
                  defaultValue={row?.color ?? "#314ef2"}
                />
              </label>
            </div>
            {row && (
              <label className="check">
                <input
                  type="checkbox"
                  name="isArchived"
                  defaultChecked={row.isArchived}
                />
                تصنيف مؤرشف
              </label>
            )}
            <button disabled={busy}>حفظ التصنيف</button>
          </form>
        </Modal>
      )}
    </>
  );
}
