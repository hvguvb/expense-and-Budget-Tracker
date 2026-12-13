import { Router } from "express";
import { dashboard } from "../services/planning/dashboard.js";
import { reports } from "../services/planning/reports.js";
import {
  setup,
  setupIncome,
  startDemo,
  removeDemo,
} from "../services/planning/setup.js";
import { savePlan, validateShares } from "../services/planning/plans.js";
import {
  period,
  plan,
  onboarding,
  setupStep,
  demo,
  reportPeriod,
} from "../validators/planning.js";
import { key } from "../validators/finance.js";
export const planningRoutes = Router();
planningRoutes.get("/reports", async (req, res) => {
  res.json(await reports(res.locals.owner, reportPeriod.parse(req.query)));
});
planningRoutes.get(["/dashboard", "/budgets"], async (req, res) => {
  const result = await dashboard(res.locals.owner, period.parse(req.query));
  res.json(req.path === "/budgets" ? result.budget : result);
});
planningRoutes.put("/budgets", async (req, res) => {
  await savePlan(res.locals.owner, plan.parse(req.body));
  res.sendStatus(204);
});
planningRoutes.post("/onboarding", async (req, res) => {
  await setup(
    res.locals.owner,
    onboarding.parse(req.body),
    key.parse(req.get("Idempotency-Key")),
  );
  res.sendStatus(204);
});
planningRoutes.post("/onboarding/validate", (req, res) => {
  const data = setupStep.parse(req.body);
  if ("income" in data) setupIncome(data.income.amount, data.currency);
  else validateShares(data.items);
  res.sendStatus(204);
});
planningRoutes.post("/demo", async (req, res) => {
  const { currency, timezone } = demo.parse(req.body);
  await startDemo(res.locals.owner, currency, timezone);
  res.sendStatus(204);
});
planningRoutes.delete("/demo", async (_req, res) => {
  await removeDemo(res.locals.owner);
  res.sendStatus(204);
});
