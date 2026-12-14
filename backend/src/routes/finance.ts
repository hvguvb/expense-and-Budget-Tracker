import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { rateLimit } from "express-rate-limit";
import { exportAccount, requestDeletion } from "../services/privacy.js";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import mongoose from "mongoose";
import type { AuthConfig } from "../config/auth.js";
import { browserCookies } from "../middleware/authBrowser.js";
import { authenticate } from "../services/authSessions.js";
import { AuthError } from "../utils/authError.js";
import {
  balances,
  createAccount,
  editAccount,
  removeAccount,
  setDefaultAccount,
} from "../services/finance/accounts.js";
import { migrateDefaults } from "../services/finance/defaults.js";
import {
  categories,
  initCategories,
  newCategory,
  updateCategory,
  reorderCategories,
  removeCategory,
} from "../services/finance/categories.js";
import {
  detail,
  createEntry,
  editEntry,
  deleteEntry,
  bulkEntries,
} from "../services/finance/entries.js";
import { history } from "../services/finance/history.js";
import * as v from "../validators/finance.js";
import { settingsRoutes } from "./settings.js";
import { receiptRoutes } from "./receipts.js";
import { phase9Routes } from "./phase9.js";
import { planningRoutes } from "./planning.js";
import { timezone } from "../validators/planning.js";
import { recurringInput, recurringEdit } from "../validators/recurring.js";
import * as goalsValidator from "../validators/goals.js";
import * as goalsService from "../services/finance/goals.js";
import {
  listRules,
  createRule,
  editRule,
  changeRule,
  processRules,
} from "../services/planning/recurring.js";
export function financeRoutes(cfg: AuthConfig) {
  const router = express.Router(),
    cookies = browserCookies(cfg);
  router.use((_req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Request-ID": randomUUID() });
    next();
  });
  router.use(
    cors({
      origin: cfg.CLIENT_URL,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type", "X-CSRF-Token", "Idempotency-Key"],
    }),
    cookieParser(),
    cookies.protect,
  );
  router.use("/imports", express.json({ limit: "600kb" }));
  router.use(express.json({ limit: "32kb" }));
  router.use(async (req, res, next) => {
    const identity = await authenticate(
      cfg,
      req.cookies[cookies.prefix + "access"],
    );
    res.locals.owner = identity.userId;
    res.locals.sid = identity.sid;
    next();
  });
  router.get("/account/export", async (_req, res) => {
    res.set("Content-Disposition", 'attachment; filename="tracker-data.json"');
    res.type("application/json");
    await pipeline(
      Readable.from(exportAccount(res.locals.owner), { objectMode: false }),
      res,
    );
  });
  router.delete(
    "/account",
    rateLimit({
      windowMs: 15 * 60_000,
      limit: 12,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
    async (req, res) => {
      const body = z
        .strictObject({
          expectedUserId: v.id,
          password: z.string().min(1).max(128),
          confirmation: z.literal("حذف حسابي"),
          recoverable: z.boolean(),
        })
        .parse(req.body);
      if (body.expectedUserId !== res.locals.owner)
        throw new AuthError(403, "تغيّر الحساب. حدّث الصفحة قبل المحاولة.");
      const result = await requestDeletion(
        res.locals.owner,
        res.locals.sid,
        body.password,
        body.recoverable,
      );
      cookies.clear(res);
      res.json(result);
    },
  );
  router.use(settingsRoutes);
  router.use(receiptRoutes);
  router.use(phase9Routes);
  router.use(planningRoutes);
  router.get("/goals", async (req, res) =>
    res.json(
      await goalsService.goals(
        res.locals.owner,
        z.strictObject({ timezone }).parse(req.query).timezone,
      ),
    ),
  );
  router.post("/goals", async (req, res) =>
    res
      .status(201)
      .json(
        await goalsService.createGoal(
          res.locals.owner,
          goalsValidator.goalCreate.parse(req.body),
          v.key.parse(req.get("Idempotency-Key")),
          z.strictObject({ timezone }).parse(req.query).timezone,
        ),
      ),
  );
  router.put("/goals/:id", async (req, res) =>
    res.json(
      await goalsService.editGoal(
        res.locals.owner,
        v.id.parse(req.params.id),
        goalsValidator.goalEdit.parse(req.body),
        z.strictObject({ timezone }).parse(req.query).timezone,
      ),
    ),
  );
  router.post("/goals/:id/status", async (req, res) =>
    res.json(
      await goalsService.setGoalStatus(
        res.locals.owner,
        v.id.parse(req.params.id),
        goalsValidator.goalStatus.parse(req.body),
        z.strictObject({ timezone }).parse(req.query).timezone,
      ),
    ),
  );
  router.get("/goals/:id/contributions", async (req, res) =>
    res.json(
      await goalsService.contributions(
        res.locals.owner,
        v.id.parse(req.params.id),
      ),
    ),
  );
  router.post("/goals/:id/contributions", async (req, res) =>
    res.json(
      await goalsService.contribute(
        res.locals.owner,
        v.id.parse(req.params.id),
        goalsValidator.contribution.parse(req.body),
        v.key.parse(req.get("Idempotency-Key")),
      ),
    ),
  );
  router.get("/debts", async (req, res) =>
    res.json(
      await goalsService.debts(
        res.locals.owner,
        z.strictObject({ timezone }).parse(req.query).timezone,
      ),
    ),
  );
  router.post("/debts", async (req, res) =>
    res
      .status(201)
      .json(
        await goalsService.createDebt(
          res.locals.owner,
          goalsValidator.debtCreate.parse(req.body),
          v.key.parse(req.get("Idempotency-Key")),
          z.strictObject({ timezone }).parse(req.query).timezone,
        ),
      ),
  );
  router.put("/debts/:id", async (req, res) =>
    res.json(
      await goalsService.editDebt(
        res.locals.owner,
        v.id.parse(req.params.id),
        goalsValidator.debtEdit.parse(req.body),
        z.strictObject({ timezone }).parse(req.query).timezone,
      ),
    ),
  );
  router.get("/debts/:id/payments", async (req, res) =>
    res.json(
      await goalsService.payments(res.locals.owner, v.id.parse(req.params.id)),
    ),
  );
  router.post("/debts/:id/payments", async (req, res) =>
    res.json(
      await goalsService.payDebt(
        res.locals.owner,
        v.id.parse(req.params.id),
        goalsValidator.payment.parse(req.body),
        v.key.parse(req.get("Idempotency-Key")),
      ),
    ),
  );
  router.get("/recurring/upcoming", async (req, res) =>
    res.json(
      await listRules(
        res.locals.owner,
        true,
        z.strictObject({ timezone }).parse(req.query).timezone,
      ),
    ),
  );
  router.post("/recurring/process", async (_req, res) =>
    res.json(await processRules(res.locals.owner)),
  );
  router.get("/recurring", async (_req, res) =>
    res.json(await listRules(res.locals.owner)),
  );
  router.post("/recurring", async (req, res) =>
    res
      .status(201)
      .json(
        await createRule(
          res.locals.owner,
          recurringInput.parse(req.body),
          v.key.parse(req.get("Idempotency-Key")),
        ),
      ),
  );
  router.put("/recurring/:id", async (req, res) => {
    const data = recurringEdit.parse(req.body);
    res.json(
      await editRule(
        res.locals.owner,
        v.id.parse(req.params.id),
        data.data,
        data.version,
      ),
    );
  });
  for (const action of ["pause", "resume", "cancel"] as const)
    router.post("/recurring/:id/" + action, async (req, res) => {
      const data = z.strictObject({ version: v.version }).parse(req.body);
      res.json(
        await changeRule(
          res.locals.owner,
          v.id.parse(req.params.id),
          action,
          data.version,
        ),
      );
    });
  router.post("/finance/init", async (_req, res) => {
    await initCategories(res.locals.owner);
    await migrateDefaults(res.locals.owner);
    res.sendStatus(204);
  });
  router.get("/accounts", async (req, res) =>
    res.json(
      await balances(
        res.locals.owner,
        z.strictObject({ timezone }).parse(req.query).timezone,
      ),
    ),
  );
  router.post("/accounts", async (req, res) =>
    res
      .status(201)
      .json(await createAccount(res.locals.owner, v.account.parse(req.body))),
  );
  router.put("/accounts/:id/default", async (req, res) => {
    const body = z.strictObject({ version: v.version }).parse(req.body);
    await setDefaultAccount(
      res.locals.owner,
      v.id.parse(req.params.id),
      body.version,
    );
    res.sendStatus(204);
  });
  router.put("/accounts/:id", async (req, res) => {
    await editAccount(
      res.locals.owner,
      v.id.parse(req.params.id),
      v.accountEdit.parse(req.body),
    );
    res.sendStatus(204);
  });
  router.get("/categories", async (_req, res) =>
    res.json(await categories(res.locals.owner)),
  );
  router.delete("/accounts/:id", async (req, res) => {
    const body = z.strictObject({ version: v.version }).parse(req.body);
    res.json(
      await removeAccount(
        res.locals.owner,
        v.id.parse(req.params.id),
        body.version,
      ),
    );
  });
  router.post("/categories", async (req, res) =>
    res
      .status(201)
      .json(await newCategory(res.locals.owner, v.category.parse(req.body))),
  );
  router.post("/categories/reorder", async (req, res) => {
    await reorderCategories(res.locals.owner, v.reorder.parse(req.body).items);
    res.sendStatus(204);
  });
  router.put("/categories/:id", async (req, res) => {
    await updateCategory(
      res.locals.owner,
      v.id.parse(req.params.id),
      v.categoryEdit.parse(req.body),
    );
    res.sendStatus(204);
  });
  const versionBody = z.strictObject({ version: v.version });
  router.delete("/categories/:id", async (req, res) =>
    res.json(
      await removeCategory(
        res.locals.owner,
        v.id.parse(req.params.id),
        versionBody.parse(req.body).version,
      ),
    ),
  );
  router.post("/transactions/bulk", async (req, res) => {
    const b = v.bulk.parse(req.body);
    res.json(
      await bulkEntries(
        res.locals.owner,
        b.items,
        b.action === "categorize" ? b.categoryId : undefined,
      ),
    );
  });
  router.post("/transactions/:id/duplicate", async (req, res) =>
    res
      .status(201)
      .json(
        await createEntry(
          res.locals.owner,
          { duplicate: v.id.parse(req.params.id) },
          v.key.parse(req.get("Idempotency-Key")),
        ),
      ),
  );
  for (const [path, type] of [
    ["/transactions", undefined],
    ["/income", "income"],
    ["/expenses", "expense"],
    ["/transfers", "transfer"],
  ] as const) {
    function payload(raw: unknown) {
      if (!type) return v.entry.parse(raw);
      const obj = z.record(z.string(), z.unknown()).parse(raw);
      if (obj.type !== undefined && obj.type !== type)
        throw new AuthError(400, "نوع العملية غير صحيح.");
      return v.entry.parse({ ...obj, type });
    }
    router.get(path, async (req, res) =>
      res.json(
        await history(
          res.locals.owner,
          v.query.parse({ ...req.query, ...(type ? { type } : {}) }),
        ),
      ),
    );
    router.post(path, async (req, res) =>
      res
        .status(201)
        .json(
          await createEntry(
            res.locals.owner,
            payload(req.body),
            v.key.parse(req.get("Idempotency-Key")),
          ),
        ),
    );
    router.get(path + "/:id", async (req, res) =>
      res.json(await detail(res.locals.owner, v.id.parse(req.params.id), type)),
    );
    router.put(path + "/:id", async (req, res) => {
      const b = z
        .strictObject({ version: v.version, data: z.unknown() })
        .parse(req.body);
      res.json(
        await editEntry(
          res.locals.owner,
          v.id.parse(req.params.id),
          payload(b.data),
          b.version,
          type,
        ),
      );
    });
    router.delete(path + "/:id", async (req, res) => {
      await deleteEntry(
        res.locals.owner,
        v.id.parse(req.params.id),
        versionBody.parse(req.body).version,
        type,
      );
      res.sendStatus(204);
    });
  }
  const errors: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof AuthError) {
      res.status(err.status).json({ message: err.message });
      return;
    }
    if (
      err instanceof z.ZodError ||
      err instanceof mongoose.Error.ValidationError ||
      err.type === "entity.parse.failed"
    ) {
      res.status(400).json({ message: "تحقق من الحقول والتاريخ والعملة." });
      return;
    }
    if (err.type === "entity.too.large") {
      res.status(413).json({ message: "حجم الطلب كبير." });
      return;
    }
    if (err.code === 11000 || err instanceof mongoose.Error.VersionError) {
      res.status(409).json({ message: "الاسم مستخدم أو تغيّر السجل." });
      return;
    }
    console.error(
      "Finance request failed",
      res.getHeader("X-Request-ID"),
      err.name,
    );
    res.status(500).json({ message: "تعذّر إكمال العملية." });
  };
  router.use(errors);
  return router;
}
