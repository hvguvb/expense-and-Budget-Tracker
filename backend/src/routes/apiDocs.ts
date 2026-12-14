import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { z, type ZodType } from "zod";
import * as auth from "../validators/auth.js";
import * as finance from "../validators/finance.js";
import * as planning from "../validators/planning.js";
import * as goals from "../validators/goals.js";
import * as recurring from "../validators/recurring.js";
import { importBody } from "../services/finance/imports.js";

// Request schemas use the same validators as the handlers to prevent drift.
const paths: Record<string, Record<string, unknown>> = {};
function operation(
  method: string,
  path: string,
  status: number,
  body?: ZodType,
  options: { public?: boolean; key?: boolean; description?: string } = {},
) {
  const params: unknown[] = [];
  for (const match of path.matchAll(/\{([^}]+)\}/g))
    params.push({
      name: match[1],
      in: "path",
      required: true,
      schema: { type: "string" },
    });
  if (method !== "get") {
    params.push({
      name: "Origin",
      in: "header",
      required: true,
      schema: { type: "string" },
      description: "Must equal CLIENT_URL.",
    });
    params.push({
      name: "X-CSRF-Token",
      in: "header",
      required: true,
      schema: { type: "string" },
      description: "Token from GET /auth/csrf, using the same cookie jar.",
    });
  }
  if (options.key)
    params.push({
      name: "Idempotency-Key",
      in: "header",
      required: true,
      schema: { type: "string", format: "uuid" },
    });
  const responses: Record<string, unknown> = {
    [String(status)]:
      status === 204
        ? { description: "Success; no response body" }
        : {
            description: "Success",
            content: { "application/json": { schema: {} } },
          },
    "400": { $ref: "#/components/responses/Error" },
    "401": { $ref: "#/components/responses/Error" },
    "403": { $ref: "#/components/responses/Error" },
    "404": { $ref: "#/components/responses/Error" },
    "409": { $ref: "#/components/responses/Error" },
    "413": { $ref: "#/components/responses/Error" },
    "429": { $ref: "#/components/responses/Error" },
  };
  const requestBody = body
    ? {
        required: true,
        content: {
          "application/json": {
            schema: z.toJSONSchema(body, {
              unrepresentable: "any",
              io: "input",
            }),
          },
        },
      }
    : undefined;
  (paths[path] ??= {})[method] = {
    description: options.description,
    parameters: params,
    security: options.public ? [] : [{ accessCookie: [] }],
    requestBody,
    responses,
  };
}
const pub = { public: true };
operation("get", "/health", 200, undefined, pub);
operation("get", "/ready", 200, undefined, pub);
operation("get", "/auth/csrf", 200, undefined, pub);
operation("post", "/auth/register", 202, auth.registration, pub);
for (const p of ["resend-verification", "forgot-password"])
  operation("post", `/auth/${p}`, 202, auth.address, pub);
operation("post", "/auth/verify-email", 204, auth.verification, pub);
operation("post", "/auth/reset-password", 204, auth.reset, pub);
operation("post", "/auth/login", 204, auth.credentials, pub);
operation("post", "/auth/restore", 204, auth.credentials, pub);
operation("post", "/auth/refresh", 204, undefined, pub);
for (const p of ["me", "sessions"]) operation("get", `/auth/${p}`, 200);
operation("delete", "/auth/sessions/{id}", 204);
for (const p of ["logout", "logout-all"]) operation("post", `/auth/${p}`, 204);
operation("get", "/account/export", 200);
operation(
  "delete",
  "/account",
  200,
  z.strictObject({
    password: z.string().min(1).max(128),
    confirmation: z.literal("حذف حسابي"),
    recoverable: z.boolean(),
    expectedUserId: finance.id,
  }),
);
operation("get", "/accounts", 200);
operation("post", "/accounts", 201, finance.account);
operation("put", "/accounts/{id}", 204, finance.accountEdit);
const version = z.strictObject({ version: finance.version });
operation("put", "/accounts/{id}/default", 204, version);
operation("delete", "/accounts/{id}", 200, version);
operation("get", "/categories", 200);
operation("post", "/categories", 201, finance.category);
operation("put", "/categories/{id}", 204, finance.categoryEdit);
operation("delete", "/categories/{id}", 200, version);
operation("post", "/categories/reorder", 204, finance.reorder);
for (const p of ["transactions", "income", "expenses", "transfers"] as const) {
  operation("get", `/${p}`, 200);
  const entryBody =
    p === "transactions"
      ? finance.entry
      : finance.entry.options
          .find(
            (option) =>
              option.shape.type.value ===
              (p === "income"
                ? "income"
                : p === "expenses"
                  ? "expense"
                  : "transfer"),
          )!
          .extend({
            type: z
              .literal(
                p === "income"
                  ? "income"
                  : p === "expenses"
                    ? "expense"
                    : "transfer",
              )
              .optional(),
          });
  operation("post", `/${p}`, 201, entryBody, { key: true });
  operation("get", `/${p}/{id}`, 200);
  operation(
    "put",
    `/${p}/{id}`,
    200,
    z.strictObject({ version: finance.version, data: entryBody }),
  );
  operation("delete", `/${p}/{id}`, 204, version);
}
operation("post", "/transactions/bulk", 200, finance.bulk);
operation("post", "/transactions/{id}/duplicate", 201, undefined, {
  key: true,
});
operation("post", "/finance/init", 204);
operation("get", "/reports", 200);
for (const p of ["dashboard", "budgets"]) operation("get", `/${p}`, 200);
operation("put", "/budgets", 204, planning.plan);
operation("post", "/onboarding", 204, planning.onboarding, { key: true });
operation("post", "/onboarding/validate", 204, planning.setupStep);
operation("post", "/demo", 204, planning.demo);
operation("delete", "/demo", 204);
operation("get", "/recurring", 200);
operation("get", "/recurring/upcoming", 200);
operation("post", "/recurring", 201, recurring.recurringInput, { key: true });
operation("put", "/recurring/{id}", 200, recurring.recurringEdit);
for (const p of ["pause", "resume", "cancel"])
  operation("post", `/recurring/{id}/${p}`, 200, version);
operation("post", "/recurring/process", 200);
operation("get", "/goals", 200);
operation("post", "/goals", 201, goals.goalCreate, { key: true });
operation("put", "/goals/{id}", 200, goals.goalEdit);
operation("post", "/goals/{id}/status", 200, goals.goalStatus);
operation("get", "/goals/{id}/contributions", 200);
operation("post", "/goals/{id}/contributions", 200, goals.contribution, {
  key: true,
});
operation("get", "/debts", 200);
operation("post", "/debts", 201, goals.debtCreate, { key: true });
operation("put", "/debts/{id}", 200, goals.debtEdit);
operation("get", "/debts/{id}/payments", 200);
operation("post", "/debts/{id}/payments", 200, goals.payment, { key: true });
operation("get", "/receipts/{id}", 200);
operation("post", "/receipts/{id}", 201, undefined, {
  description:
    "Raw JPG, PNG, WebP or PDF bytes (up to 5 MB); filename and version query parameters are required.",
});
operation("delete", "/receipts/{id}", 200, version);
operation("post", "/imports/preview", 200, importBody);
operation("post", "/imports", 200, importBody, { key: true });
for (const p of ["transactions", "monthly", "personal"])
  operation("get", `/exports/${p}`, 200);
operation("get", "/settings", 200);
operation(
  "patch",
  "/settings",
  200,
  z.strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    preferredCurrency: finance.currency.optional(),
    firstDayOfWeek: z.number().int().min(0).max(6).optional(),
    defaultAccountId: finance.id.nullable().optional(),
    theme: z.enum(["light", "dark", "system"]).optional(),
    timezone: planning.timezone.removeDefault().nullable().optional(),
    notifications: z
      .strictObject({
        budget: z.boolean(),
        debt: z.boolean(),
        recurring: z.boolean(),
        savings: z.boolean(),
      })
      .partial()
      .optional(),
    budget: z.strictObject({ carryForward: z.boolean().optional() }).optional(),
  }),
);
operation("get", "/notifications", 200);
operation(
  "post",
  "/notifications/sync",
  200,
  z.strictObject({ timezone: planning.timezone.removeDefault().optional() }),
);
operation(
  "patch",
  "/notifications/{id}",
  200,
  z.strictObject({ read: z.boolean() }),
);
// Query schemas retain the same constraints as the route validators.
function addQuery(path: string, method: string, schema: ZodType) {
  const json = z.toJSONSchema(schema, {
    unrepresentable: "any",
    io: "input",
  }) as {
    properties?: Record<string, unknown>;
    required?: string[];
  };
  const op = paths[path]![method] as { parameters: unknown[] };
  for (const [name, value] of Object.entries(json.properties ?? {}))
    op.parameters.push({
      in: "query",
      name,
      required: json.required?.includes(name) ?? false,
      schema: value,
    });
}
for (const p of [
  "transactions",
  "income",
  "expenses",
  "transfers",
  "exports/transactions",
])
  addQuery(`/${p}`, "get", finance.query);
for (const p of ["dashboard", "budgets"])
  addQuery(`/${p}`, "get", planning.period);
addQuery("/reports", "get", planning.reportPeriod);
addQuery(
  "/exports/monthly",
  "get",
  z.strictObject({
    month: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
    currency: finance.currency,
  }),
);
addQuery(
  "/receipts/{id}",
  "post",
  z.strictObject({
    filename: z.string(),
    version: z.coerce.number().int().nonnegative(),
  }),
);
const receiptUpload = paths["/receipts/{id}"]!.post as { requestBody: unknown };
receiptUpload.requestBody = {
  required: true,
  content: Object.fromEntries(
    ["image/jpeg", "image/png", "image/webp", "application/pdf"].map((mime) => [
      mime,
      { schema: { type: "string", format: "binary" } },
    ]),
  ),
};
for (const [path, mime] of [
  ["/receipts/{id}", "application/octet-stream"],
  ["/exports/transactions", "text/csv"],
  ["/exports/monthly", "application/pdf"],
] as const) {
  const op = paths[path]!.get as { responses: Record<string, unknown> };
  op.responses["200"] = {
    description: "File download",
    content: { [mime]: { schema: { type: "string", format: "binary" } } },
  };
}
// Public response shapes are defined from the serialization functions, not database models.
const stringSchema = { type: "string" },
  numberSchema = { type: "number" },
  boolSchema = { type: "boolean" },
  nullableString = { type: ["string", "null"] };
const objectSchema = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
});
const arraySchema = (items: unknown) => ({ type: "array", items });
const entries = (fields: string[], value: unknown = stringSchema) =>
  Object.fromEntries(fields.map((field) => [field, value]));
const listSchema = (item: unknown) =>
  objectSchema({ items: arraySchema(item) });
const entrySchema = objectSchema({
  ...entries([
    "id",
    "type",
    "amount",
    "currency",
    "date",
    "note",
    "createdAt",
    "updatedAt",
  ]),
  ...entries(
    ["categoryId", "accountId", "fromAccountId", "toAccountId"],
    nullableString,
  ),
  isRecurring: boolSchema,
  isDemo: boolSchema,
  version: numberSchema,
  source: nullableString,
  recurrenceRule: nullableString,
  receipt: {
    anyOf: [
      objectSchema({
        filename: stringSchema,
        mime: stringSchema,
        size: numberSchema,
        url: stringSchema,
      }),
      { type: "null" },
    ],
  },
});
const goalSchema = objectSchema({
  ...entries([
    "id",
    "name",
    "currency",
    "targetAmount",
    "currentAmount",
    "remaining",
    "color",
    "icon",
    "accountId",
    "status",
  ]),
  ...entries(
    ["targetDate", "requiredMonthly", "requiredDaily", "progress"],
    nullableString,
  ),
  version: numberSchema,
});
const debtSchema = objectSchema({
  ...entries([
    "id",
    "type",
    "personOrCompany",
    "originalAmount",
    "paidAmount",
    "remainingAmount",
    "currency",
    "note",
    "status",
  ]),
  dueDate: nullableString,
  version: numberSchema,
});
const recurringSchema = objectSchema({
  ...entries([
    "id",
    "type",
    "amount",
    "currency",
    "categoryId",
    "accountId",
    "note",
    "source",
    "frequency",
    "startDate",
    "timezone",
    "status",
  ]),
  ...entries(["endDate", "nextRunDate"], nullableString),
  blocked: nullableString,
  version: numberSchema,
});
function response(
  path: string,
  method: string,
  status: number,
  schema: unknown,
) {
  const op = paths[path]![method] as { responses: Record<string, unknown> };
  op.responses[String(status)] = {
    description: "Success",
    content: { "application/json": { schema } },
  };
}
response("/health", "get", 200, objectSchema({ status: { const: "ok" } }));
response("/ready", "get", 200, objectSchema({ status: { const: "ready" } }));
response("/auth/csrf", "get", 200, objectSchema({ csrfToken: stringSchema }));
for (const path of [
  "/auth/register",
  "/auth/resend-verification",
  "/auth/forgot-password",
])
  response(path, "post", 202, objectSchema({ message: stringSchema }));
response(
  "/account",
  "delete",
  200,
  objectSchema({
    deletionDueAt: nullableString,
    recoverable: boolSchema,
    cleanupPending: boolSchema,
  }),
);
response(
  "/accounts",
  "get",
  200,
  objectSchema({
    items: arraySchema(
      objectSchema({
        ...entries([
          "id",
          "name",
          "color",
          "currency",
          "type",
          "openingBalance",
          "balance",
        ]),
        isArchived: boolSchema,
        isDefault: boolSchema,
        hasTransactions: boolSchema,
        version: numberSchema,
      }),
    ),
    unassigned: arraySchema(objectSchema(entries(["currency", "balance"]))),
    totals: arraySchema(objectSchema(entries(["currency", "balance"]))),
  }),
);
for (const path of ["/accounts", "/categories"])
  response(path, "post", 201, objectSchema({ id: stringSchema }));
response(
  "/accounts/{id}",
  "delete",
  200,
  objectSchema({ deleted: boolSchema }),
);
response(
  "/categories/{id}",
  "delete",
  200,
  objectSchema({ archived: boolSchema }),
);
for (const path of ["/transactions", "/income", "/expenses", "/transfers"]) {
  response(
    path,
    "get",
    200,
    objectSchema({
      items: arraySchema(entrySchema),
      page: numberSchema,
      limit: numberSchema,
      totalItems: numberSchema,
      totalPages: numberSchema,
    }),
  );
  response(path, "post", 201, entrySchema);
  response(path + "/{id}", "get", 200, entrySchema);
  response(path + "/{id}", "put", 200, entrySchema);
}
response("/transactions/{id}/duplicate", "post", 201, entrySchema);
response("/receipts/{id}", "post", 201, entrySchema);
response("/receipts/{id}", "delete", 200, entrySchema);
for (const path of ["/goals", "/debts", "/recurring", "/recurring/upcoming"])
  response(
    path,
    "get",
    200,
    listSchema(
      path === "/goals"
        ? goalSchema
        : path === "/debts"
          ? debtSchema
          : recurringSchema,
    ),
  );
for (const [path, method, status, schema] of [
  ["/goals", "post", 201, goalSchema],
  ["/goals/{id}", "put", 200, goalSchema],
  ["/goals/{id}/status", "post", 200, goalSchema],
  ["/goals/{id}/contributions", "post", 200, goalSchema],
  ["/debts", "post", 201, debtSchema],
  ["/debts/{id}", "put", 200, debtSchema],
  ["/debts/{id}/payments", "post", 200, debtSchema],
  ["/recurring", "post", 201, recurringSchema],
  ["/recurring/{id}", "put", 200, recurringSchema],
  ...["pause", "resume", "cancel"].map(
    (action) =>
      [`/recurring/{id}/${action}`, "post", 200, recurringSchema] as const,
  ),
] as const)
  response(path, method, status, schema);
response(
  "/goals/{id}/contributions",
  "get",
  200,
  listSchema(
    objectSchema(
      entries([
        "id",
        "amount",
        "date",
        "direction",
        "accountId",
        "note",
        "transactionId",
      ]),
    ),
  ),
);
response(
  "/debts/{id}/payments",
  "get",
  200,
  listSchema(objectSchema(entries(["id", "amount", "date", "note"]))),
);
response(
  "/recurring/process",
  "post",
  200,
  objectSchema({ posted: numberSchema, blocked: numberSchema }),
);
const notificationList = objectSchema({
  notifications: arraySchema(
    objectSchema({
      ...entries(["id", "type", "title", "message", "createdAt"]),
      read: boolSchema,
    }),
  ),
  unreadCount: numberSchema,
});
for (const [path, method] of [
  ["/notifications", "get"],
  ["/notifications/sync", "post"],
  ["/notifications/{id}", "patch"],
] as const)
  response(path, method, 200, notificationList);
for (const path of [
  "/goals",
  "/goals/{id}",
  "/goals/{id}/status",
  "/debts",
  "/debts/{id}",
  "/recurring/upcoming",
])
  for (const method of Object.keys(paths[path]!))
    addQuery(path, method, z.strictObject({ timezone: planning.timezone }));
addQuery("/accounts", "get", z.strictObject({ timezone: planning.timezone }));

const readyOperation = paths["/ready"]!.get as {
  responses: Record<string, unknown>;
};
readyOperation.responses["503"] = {
  description: "Database unavailable",
  content: {
    "application/json": {
      schema: objectSchema({ status: { const: "unavailable" } }),
    },
  },
};
const receiptDownload = paths["/receipts/{id}"]!.get as {
  responses: Record<string, unknown>;
};
receiptDownload.responses["200"] = {
  description: "Original receipt bytes",
  content: Object.fromEntries(
    ["image/jpeg", "image/png", "image/webp", "application/pdf"].map((mime) => [
      mime,
      { schema: { type: "string", format: "binary" } },
    ]),
  ),
};
const profileSchema = objectSchema({
  ...entries([
    "id",
    "name",
    "email",
    "preferredCurrency",
    "onboarding",
    "monthlySalaryMinor",
    "monthlySalaryCurrency",
  ]),
  emailVerified: boolSchema,
});
response("/auth/me", "get", 200, profileSchema);
response(
  "/auth/sessions",
  "get",
  200,
  arraySchema(
    objectSchema({
      ...entries(["id", "userAgent", "ipAddress", "lastUsedAt", "expiresAt"]),
      current: boolSchema,
    }),
  ),
);
response(
  "/categories",
  "get",
  200,
  arraySchema(
    objectSchema({
      ...entries([
        "_id",
        "type",
        "nameArabic",
        "color",
        "icon",
        "createdAt",
        "updatedAt",
      ]),
      sortOrder: numberSchema,
      isDefault: boolSchema,
      isArchived: boolSchema,
      __v: numberSchema,
    }),
  ),
);
response(
  "/transactions/bulk",
  "post",
  200,
  objectSchema({ count: numberSchema }),
);
const importRow = objectSchema({
  row: numberSchema,
  status: stringSchema,
  message: stringSchema,
  data: {},
});
response(
  "/imports/preview",
  "post",
  200,
  objectSchema({
    headers: arraySchema(stringSchema),
    rows: arraySchema(importRow),
    summary: objectSchema({
      valid: numberSchema,
      duplicate: numberSchema,
      error: numberSchema,
    }),
  }),
);
response(
  "/imports",
  "post",
  200,
  objectSchema({
    imported: numberSchema,
    skipped: numberSchema,
    errors: numberSchema,
    rows: arraySchema(importRow),
  }),
);
const settingsSchema = objectSchema({
  ...entries(["name", "email", "preferredCurrency", "theme"]),
  emailVerified: boolSchema,
  firstDayOfWeek: numberSchema,
  defaultAccountId: nullableString,
  timezone: nullableString,
  notifications: objectSchema({
    budget: boolSchema,
    debt: boolSchema,
    recurring: boolSchema,
    savings: boolSchema,
  }),
  budget: objectSchema({ carryForward: boolSchema }),
});
response("/settings", "get", 200, settingsSchema);
response("/settings", "patch", 200, settingsSchema);
const budgetItem = objectSchema({
  ...entries([
    "categoryId",
    "allocation",
    "amount",
    "spent",
    "remaining",
    "projected",
    "carry",
  ]),
  alertPercent: numberSchema,
  percent: numberSchema,
  used: nullableString,
  warnings: arraySchema(stringSchema),
  hasCarry: boolSchema,
  configured: boolSchema,
});
const budgetSchema = objectSchema({
  revision: nullableString,
  mode: stringSchema,
  carryForward: boolSchema,
  inherited: boolSchema,
  items: arraySchema(budgetItem),
  total: stringSchema,
  remaining: nullableString,
});
response("/budgets", "get", 200, budgetSchema);
response(
  "/dashboard",
  "get",
  200,
  objectSchema({
    ...entries([
      "month",
      "currency",
      "end",
      "weekStart",
      "comparisonEnd",
      "balance",
      "income",
      "salary",
      "additional",
      "expenses",
      "day",
      "week",
      "savings",
      "previousExpenses",
    ]),
    current: boolSchema,
    savingsRate: nullableString,
    change: nullableString,
    balances: arraySchema(
      objectSchema({ currency: stringSchema, balance: stringSchema }),
    ),
    highest: {
      anyOf: [
        objectSchema({ categoryId: stringSchema, amount: stringSchema }),
        { type: "null" },
      ],
    },
    hasActivity: boolSchema,
    empty: boolSchema,
    demo: boolSchema,
    budget: budgetSchema,
    insights: arraySchema(stringSchema),
  }),
);
const amountByDate = objectSchema({ date: stringSchema, amount: stringSchema });
response(
  "/reports",
  "get",
  200,
  objectSchema({
    ...entries([
      "from",
      "to",
      "currency",
      "income",
      "expenses",
      "net",
      "averageDailySpending",
    ]),
    savingsRate: nullableString,
    previous: objectSchema(
      entries(["from", "to", "income", "expenses", "net"]),
    ),
    changes: objectSchema(
      entries(["income", "expenses", "net"], nullableString),
    ),
    highestExpense: {
      anyOf: [
        objectSchema({
          ...entries(["id", "date", "amount", "note"]),
          categoryId: nullableString,
          accountId: nullableString,
        }),
        { type: "null" },
      ],
    },
    categorySpending: arraySchema(
      objectSchema(entries(["categoryId", "name", "color", "amount"])),
    ),
    accountSpending: arraySchema(
      objectSchema(entries(["accountId", "name", "amount"])),
    ),
    incomeSources: arraySchema(objectSchema(entries(["source", "amount"]))),
    dailySpending: arraySchema(amountByDate),
    cumulativeSpending: arraySchema(amountByDate),
    weeklySpending: arraySchema(
      objectSchema({
        ...entries(["from", "to", "amount"]),
        categories: arraySchema(
          objectSchema(entries(["categoryId", "amount"])),
        ),
      }),
    ),
    monthly: arraySchema(
      objectSchema(entries(["month", "income", "expenses"])),
    ),
    budgetVsActual: arraySchema(
      objectSchema(entries(["month", "budget", "actual"])),
    ),
  }),
);
response(
  "/account/export",
  "get",
  200,
  objectSchema({
    exportedAt: stringSchema,
    data: objectSchema({
      profile: objectSchema({}),
      ...Object.fromEntries(
        [
          "accounts",
          "transactions",
          "categories",
          "budgets",
          "budgetPlans",
          "debts",
          "debtPayments",
          "savingsGoals",
          "goalContributions",
          "recurringRules",
          "notifications",
          "recurringOccurrences",
        ].map((name) => [name, arraySchema(objectSchema({}))]),
      ),
    }),
  }),
);

// Export endpoints serialize database records; numeric monetary fields are minor-unit strings.
const recordBase = {
  ...entries(["_id", "userId", "createdAt", "updatedAt"]),
  __v: numberSchema,
};
const rawAccount = objectSchema({
  ...recordBase,
  ...entries(["name", "type", "openingBalance", "currency", "color"]),
  isArchived: boolSchema,
  isDeleted: boolSchema,
  isDefault: boolSchema,
});
const rawCategory = objectSchema({
  ...recordBase,
  ...entries(["nameArabic", "type", "color", "icon"]),
  isDefault: boolSchema,
  isArchived: boolSchema,
  sortOrder: numberSchema,
});
const rawBudget = objectSchema({
  ...recordBase,
  ...entries(["month", "currency", "categoryId", "amount"]),
  percent: numberSchema,
  alertPercent: numberSchema,
});
const rawPlan = objectSchema({
  ...recordBase,
  ...entries(["month", "currency", "mode", "revision"]),
  carryForward: boolSchema,
});
const rawGoal = objectSchema({
  ...recordBase,
  ...entries([
    "name",
    "currency",
    "targetAmount",
    "currentAmount",
    "color",
    "icon",
    "accountId",
    "status",
  ]),
  targetDate: nullableString,
});
const rawContribution = objectSchema({
  ...recordBase,
  ...entries([
    "goalId",
    "amount",
    "direction",
    "date",
    "accountId",
    "note",
    "transactionId",
  ]),
});
const rawDebt = objectSchema({
  ...recordBase,
  ...entries([
    "type",
    "personOrCompany",
    "originalAmount",
    "paidAmount",
    "currency",
    "note",
  ]),
  dueDate: nullableString,
});
const rawPayment = objectSchema({
  ...recordBase,
  ...entries(["debtId", "amount", "date", "note"]),
});
const rawRecurring = objectSchema({
  ...recordBase,
  ...entries([
    "type",
    "amount",
    "currency",
    "categoryId",
    "accountId",
    "note",
    "frequency",
    "startDate",
    "timezone",
    "status",
  ]),
  ...entries(
    ["source", "endDate", "nextRunDate", "lastPostedDate", "blocked"],
    nullableString,
  ),
});
const rawOccurrence = objectSchema({
  ...entries([
    "_id",
    "ruleId",
    "date",
    "transactionId",
    "createdAt",
    "updatedAt",
  ]),
  __v: numberSchema,
});
const rawNotification = objectSchema({
  ...recordBase,
  ...entries(["eventKey", "type", "title", "message"]),
  read: boolSchema,
});
const rawReceipt = {
  anyOf: [
    objectSchema({
      ...entries(["filename", "mime"]),
      size: numberSchema,
      contentBase64: nullableString,
      missing: boolSchema,
    }),
    { type: "null" },
  ],
};
const rawTransaction = objectSchema({
  ...recordBase,
  ...entries(["type", "amount", "currency", "date", "note"]),
  ...entries(
    [
      "source",
      "accountId",
      "categoryId",
      "fromAccountId",
      "toAccountId",
      "recurrenceRule",
    ],
    nullableString,
  ),
  isRecurring: boolSchema,
  isDemo: boolSchema,
  receipt: rawReceipt,
});
const rawProfile = objectSchema({
  ...entries([
    "name",
    "email",
    "preferredCurrency",
    "theme",
    "monthlySalary",
    "monthlySalaryCurrency",
    "onboarding",
  ]),
  emailVerifiedAt: nullableString,
  timezone: nullableString,
  firstDayOfWeek: numberSchema,
  notificationPreferences: objectSchema({
    budget: boolSchema,
    debt: boolSchema,
    recurring: boolSchema,
    savings: boolSchema,
  }),
  budgetPreferences: objectSchema({ carryForward: boolSchema }),
});
response(
  "/account/export",
  "get",
  200,
  objectSchema({
    exportedAt: stringSchema,
    data: objectSchema({
      profile: rawProfile,
      accounts: arraySchema(rawAccount),
      transactions: arraySchema(rawTransaction),
      categories: arraySchema(rawCategory),
      budgets: arraySchema(rawBudget),
      budgetPlans: arraySchema(rawPlan),
      debts: arraySchema(rawDebt),
      debtPayments: arraySchema(rawPayment),
      savingsGoals: arraySchema(rawGoal),
      goalContributions: arraySchema(rawContribution),
      recurringRules: arraySchema(rawRecurring),
      notifications: arraySchema(rawNotification),
      recurringOccurrences: arraySchema(rawOccurrence),
    }),
  }),
);
response(
  "/exports/personal",
  "get",
  200,
  objectSchema({
    description: stringSchema,
    profile: { anyOf: [profileSchema, { type: "null" }] },
    accounts: arraySchema(rawAccount),
    categories: arraySchema(rawCategory),
    transactions: arraySchema(entrySchema),
    budgetPlans: arraySchema(rawPlan),
    budgets: arraySchema(rawBudget),
    recurring: arraySchema(rawRecurring),
    goals: arraySchema(rawGoal),
    contributions: arraySchema(rawContribution),
    debts: arraySchema(rawDebt),
    payments: arraySchema(rawPayment),
  }),
);

const spec = {
  openapi: "3.1.0",
  info: {
    title: "Expense and Budget Tracker API",
    version: "1.0.0",
    description:
      "Development reference. See README for operation details, filters and response contracts.",
  },
  servers: [{ url: "/api/v1" }],
  paths,
  components: {
    securitySchemes: {
      accessCookie: {
        type: "apiKey",
        in: "cookie",
        name: "__Host-tracker-access",
      },
    },
    responses: {
      Error: {
        description: "Request failed",
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: { message: { type: "string" } },
            },
          },
        },
      },
    },
  },
};
export const apiDocs = Router();
apiDocs.get("/openapi.json", (_req, res) => res.json(spec));
apiDocs.use("/", swaggerUi.serve, swaggerUi.setup(spec));
