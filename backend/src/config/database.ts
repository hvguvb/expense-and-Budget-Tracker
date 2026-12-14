import { Notification } from "../models/notification.js";
import { ImportRequest } from "../models/imports.js";
import { Account, Ledger, CreationRequest } from "../models/finance.js";
import { Budget, BudgetPlan } from "../models/budget.js";
import mongoose from "mongoose";
import { User } from "../models/user.js";
import { Session } from "../models/session.js";
import { ActionToken } from "../models/actionToken.js";
import { Category } from "../models/category.js";
import {
  SavingsGoal,
  GoalContribution,
  Debt,
  DebtPayment,
  GoalDebtRequest,
} from "../models/goals.js";
import {
  RecurringRule,
  RecurringOccurrence,
  RecurringRequest,
} from "../models/recurring.js";

export async function connectDatabase(uri: string) {
  try {
    await mongoose.connect(uri, {
      autoIndex: false,
      autoCreate: false,
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
    });
    // Wait for unique and TTL indexes before accepting requests. Never drop existing indexes.
    await Promise.all([
      User.createIndexes(),
      Notification.createIndexes(),
      Account.createIndexes(),
      Ledger.createIndexes(),
      Budget.createIndexes(),
      BudgetPlan.createIndexes(),
      CreationRequest.createIndexes(),
      ImportRequest.createIndexes(),
      Session.createIndexes(),
      ActionToken.createIndexes(),
      Category.createIndexes(),
      RecurringRule.createIndexes(),
      RecurringOccurrence.createIndexes(),
      RecurringRequest.createIndexes(),
      SavingsGoal.createIndexes(),
      GoalContribution.createIndexes(),
      Debt.createIndexes(),
      DebtPayment.createIndexes(),
      GoalDebtRequest.createIndexes(),
    ]);
  } catch {
    await mongoose.disconnect();
    throw new Error(
      "MongoDB startup failed. Check connectivity, database permissions and indexes.",
    );
  }
}
export async function requireTransactions() {
  const hello = await mongoose.connection.db?.command({ hello: 1 });
  if (!hello?.setName && hello?.msg !== "isdbgrid")
    throw new Error(
      "Authentication requires a MongoDB replica set or sharded cluster. See README or start the Docker Compose stack.",
    );
}
export async function databaseReady() {
  const { db, readyState } = mongoose.connection;
  if (!db || readyState !== 1) return false;
  try {
    await db.command({ ping: 1 }, { timeoutMS: 1500 });
    return true;
  } catch {
    return false;
  }
}
export function disconnectDatabase() {
  return mongoose.disconnect();
}
