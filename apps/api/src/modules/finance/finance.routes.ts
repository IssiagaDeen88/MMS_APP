import { EXPENSE_ATTACHMENT_MAX_BYTES, idSchema } from "@micka/shared";
import express, { Router, type Request, type Response, type Router as ExpressRouter } from "express";
import type { RequestMeta } from "../../lib/audit.js";
import { authenticate, getAuth } from "../../middlewares/authenticate.js";
import { requireAnyPermission, requirePermission } from "../../middlewares/require-permission.js";
import * as expenses from "./expenses.service.js";
import * as transfers from "./transfers.service.js";
import * as treasury from "./treasury.service.js";

/** Finances et trésorerie (section 4.7). */

const meta = (req: Request): RequestMeta => ({ ipAddress: req.ip, userAgent: req.get("user-agent") });
const id = (req: Request) => idSchema.parse(req.params.id);
const sendCsv = (res: Response, name: string, body: string) =>
  res
    .set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"` })
    .send(body);

export const financeRouter: ExpressRouter = Router();
financeRouter.use(authenticate());

// Trésorerie -----------------------------------------------------------------

/** GET /api/v1/finance/treasury?from&to : état par mode de paiement (reçu, sorti, solde). */
financeRouter.get("/treasury", requirePermission("finance.view"), async (req, res) => {
  res.json(await treasury.getTreasury(getAuth(req), req.query));
});
financeRouter.get("/journal", requirePermission("finance.view"), async (req, res) => {
  res.json(await treasury.getJournal(getAuth(req), req.query));
});
financeRouter.get("/journal/export", requirePermission("finance.view", "finance.export"), async (req, res) => {
  sendCsv(res, "journal-tresorerie", await treasury.exportJournalCsv(getAuth(req), req.query));
});
/** Solde de départ d'un mode ou correction (motif obligatoire). */
financeRouter.post("/adjustments", requirePermission("finance.transfer"), async (req, res) => {
  res.status(201).json(await treasury.recordAdjustment(getAuth(req), req.body, meta(req)));
});
/** Modes de paiement actifs (formulaires). */
financeRouter.get("/payment-methods", requireAnyPermission("finance.view", "finance.expense_create", "finance.transfer"), async (req, res) => {
  res.json(await transfers.listActiveMethods(getAuth(req)));
});

// Transferts -----------------------------------------------------------------

financeRouter.get("/transfers", requirePermission("finance.view"), async (req, res) => {
  res.json(await transfers.listTransfers(getAuth(req), req.query));
});
financeRouter.post("/transfers", requirePermission("finance.transfer"), async (req, res) => {
  res.status(201).json(await transfers.createTransfer(getAuth(req), req.body, meta(req)));
});
financeRouter.post("/transfers/:id/cancel", requirePermission("finance.transfer"), async (req, res) => {
  res.json(await transfers.cancelTransfer(getAuth(req), id(req), req.body, meta(req)));
});

// Catégories de dépenses -----------------------------------------------------

const expenseAccess = requireAnyPermission("finance.view", "finance.expense_create", "finance.expense_validate");

financeRouter.get("/expense-categories", expenseAccess, async (req, res) => {
  res.json(await expenses.listExpenseCategories(getAuth(req)));
});
financeRouter.post("/expense-categories", requirePermission("finance.expense_validate"), async (req, res) => {
  res.status(201).json(await expenses.createExpenseCategory(getAuth(req), req.body, meta(req)));
});
financeRouter.patch("/expense-categories/:id", requirePermission("finance.expense_validate"), async (req, res) => {
  res.json(await expenses.updateExpenseCategory(getAuth(req), id(req), req.body, meta(req)));
});

// Dépenses --------------------------------------------------------------------

/** Sans « Consulter les finances » : seulement ses propres dépenses (contrôlé par le service). */
financeRouter.get("/expenses", expenseAccess, async (req, res) => {
  res.json(await expenses.listExpenses(getAuth(req), req.query));
});
financeRouter.get("/expenses/export", requirePermission("finance.export"), async (req, res) => {
  sendCsv(res, "depenses", await expenses.exportExpensesCsv(getAuth(req), req.query));
});
financeRouter.get("/expenses/:id", expenseAccess, async (req, res) => {
  res.json(await expenses.getExpense(getAuth(req), id(req)));
});
financeRouter.post("/expenses", requirePermission("finance.expense_create"), async (req, res) => {
  res.status(201).json(await expenses.createExpense(getAuth(req), req.body, meta(req)));
});
financeRouter.post("/expenses/:id/approve", requirePermission("finance.expense_validate"), async (req, res) => {
  res.json(await expenses.approveExpense(getAuth(req), id(req), meta(req)));
});
financeRouter.post("/expenses/:id/reject", requirePermission("finance.expense_validate"), async (req, res) => {
  res.json(await expenses.rejectExpense(getAuth(req), id(req), req.body, meta(req)));
});
financeRouter.post("/expenses/:id/cancel", requireAnyPermission("finance.expense_create", "finance.expense_validate"), async (req, res) => {
  res.json(await expenses.cancelExpense(getAuth(req), id(req), req.body, meta(req)));
});
/** PUT : corps = fichier brut (photo ou PDF, 2 Mo) ; nom du fichier dans l'en-tête X-File-Name. */
financeRouter.put(
  "/expenses/:id/attachment",
  requireAnyPermission("finance.expense_create", "finance.expense_validate"),
  express.raw({ type: () => true, limit: EXPENSE_ATTACHMENT_MAX_BYTES }),
  async (req, res) => {
    const name = req.get("x-file-name");
    res.json(await expenses.setExpenseAttachment(getAuth(req), id(req), req.body, name ? decodeURIComponent(name) : undefined, meta(req)));
  },
);
financeRouter.get("/expenses/:id/attachment", expenseAccess, async (req, res) => {
  const file = await expenses.getExpenseAttachment(getAuth(req), id(req));
  res
    .set({
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(file.fileName)}"`,
      "Cache-Control": "private, max-age=0",
      "X-Content-Type-Options": "nosniff",
    })
    .send(Buffer.from(file.data));
});
