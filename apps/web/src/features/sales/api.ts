import type { CheckoutInput, DiscountInput, PaymentStatus, SaleStatus } from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { Page } from "@/features/users/types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SessionMethod {
  paymentMethodId: string;
  name: string;
  kind: "CASH" | "MOBILE_MONEY" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
  requiresReference: boolean;
  isActive: boolean;
  received: number;
  paymentsCount: number;
  openingFloat: number;
  expected: number;
  declared: number | null;
  difference: number | null;
}

export interface CashSession {
  id: string;
  status: "OPEN" | "CLOSED" | "VALIDATED";
  openingFloat: number;
  openedAt: string;
  closedAt: string | null;
  validatedAt: string | null;
  note: string | null;
  closingNote: string | null;
  validationNote: string | null;
  cashRegister: { id: string; name: string };
  openedBy: { id: string; fullName: string };
  closedBy: { id: string; fullName: string } | null;
  validatedBy: { id: string; fullName: string } | null;
  methods: SessionMethod[];
  salesCount: number;
  salesTotal: number;
  creditTotal: number;
  receivedTotal: number;
  expectedTotal: number;
  differenceTotal: number | null;
}

export interface RegisterOption {
  id: string;
  name: string;
  openSession: { id: string; openedAt: string; openedBy: { id: string; fullName: string } } | null;
}

export interface CartLine {
  id: string;
  product: {
    id: string;
    name: string;
    reference: string;
    imageUrl: string | null;
    unit: { id: string; name: string; symbol: string; allowsDecimal: boolean } | null;
    trackStock: boolean;
    salePrice: number;
    archived: boolean;
  } | null;
  quantity: number;
  unitPrice: number;
  priceOverridden: boolean;
  discount: DiscountInput | null;
  gross: number;
  lineDiscount: number;
  globalShare: number;
  net: number;
  available: number | null;
  insufficientStock: boolean;
}

export interface Cart {
  id: string;
  status: "OPEN" | "ON_HOLD" | "CONVERTED" | "ABANDONED";
  label: string | null;
  createdAt: string;
  updatedAt: string;
  customer: { id: string; name: string; phone: string | null; balance: number; creditLimit: number; availableCredit: number } | null;
  lines: CartLine[];
  globalDiscountInput: DiscountInput | null;
  totals: {
    itemsCount: number;
    linesCount: number;
    subtotal: number;
    lineDiscounts: number;
    globalDiscount: number;
    discountTotal: number;
    total: number;
    vatTotal: number;
    vatRate: number;
  };
  discount: { pct: number; maxPct: number; canOverride: boolean; approvedPct: number | null; approvedBy: string | null; needsApproval: boolean };
  warnings: { insufficientStock: boolean; unavailableProducts: boolean };
}

export interface CartSummary {
  id: string;
  status: Cart["status"];
  label: string | null;
  customer: string | null;
  linesCount: number;
  total: number;
  updatedAt: string;
}

export interface PosProduct {
  id: string;
  name: string;
  reference: string;
  barcode: string | null;
  imageUrl: string | null;
  salePrice: number;
  unit: { symbol: string; allowsDecimal: boolean } | null;
  category: string | null;
  trackStock: boolean;
  stock: number | null;
  stockStatus: "ok" | "low" | "out" | "untracked";
  exact: boolean;
}

export interface SalePayment {
  id: string;
  method: string;
  kind: SessionMethod["kind"];
  amount: number;
  tendered: number | null;
  change: number;
  reference: string | null;
  createdAt: string;
}

export interface Sale {
  id: string;
  number: string;
  createdAt: string;
  status: SaleStatus;
  statusLabel: string;
  paymentStatus: PaymentStatus;
  paymentStatusLabel: string;
  customer: { id: string; name: string; phone: string | null; address: string | null } | null;
  seller: { id: string; fullName: string };
  cashRegister: string | null;
  cashSessionId: string | null;
  items: {
    id: string;
    productId: string | null;
    reference: string | null;
    description: string;
    unit: string | null;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    lineTotal: number;
    unitCost?: number;
  }[];
  subtotal: number;
  discountTotal: number;
  vatTotal: number;
  total: number;
  paidAmount: number;
  due: number;
  change: number;
  costTotal?: number;
  margin?: number;
  discountApprovedBy: string | null;
  note: string | null;
  payments: SalePayment[];
  company: {
    name: string;
    legalName: string | null;
    nif: string | null;
    rccm: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    logoUrl: string | null;
    invoiceFooter: string | null;
    receiptFooter: string | null;
    vatEnabled: boolean;
  };
}

export interface SaleListItem {
  id: string;
  number: string;
  createdAt: string;
  status: SaleStatus;
  paymentStatus: PaymentStatus;
  customer: { id: string; name: string } | null;
  seller: { id: string; fullName: string };
  itemsCount: number;
  total: number;
  paidAmount: number;
  due: number;
}

export interface SaleListParams {
  q?: string;
  from?: string;
  to?: string;
  paymentStatus?: string;
  cashSessionId?: string;
  page?: number;
}

// ---------------------------------------------------------------------------
// Caisse
// ---------------------------------------------------------------------------

export const salesKeys = {
  session: ["cash", "current"] as const,
  sessions: (p: object) => ["cash", "sessions", p] as const,
  sessionDetail: (id: string) => ["cash", "session", id] as const,
  registers: ["cash", "registers"] as const,
  carts: ["carts"] as const,
  cart: (id: string) => ["carts", id] as const,
  currentCart: ["carts", "current"] as const,
  sales: (p: SaleListParams) => ["sales", "list", p] as const,
  sale: (id: string) => ["sales", "detail", id] as const,
};

export const useCurrentSession = () =>
  useQuery({
    queryKey: salesKeys.session,
    queryFn: ({ signal }) => api.request<{ session: CashSession | null }>("/cash/sessions/current", { signal }),
    select: (d) => d.session,
  });

export const useRegisters = (enabled = true) =>
  useQuery({ queryKey: salesKeys.registers, queryFn: ({ signal }) => api.request<RegisterOption[]>("/cash/registers", { signal }), enabled });

export const useSessions = (params: { page: number; status?: string }) =>
  useQuery({
    queryKey: salesKeys.sessions(params),
    queryFn: ({ signal }) => api.request<Page<CashSession>>(`/cash/sessions?page=${params.page}${params.status ? `&status=${params.status}` : ""}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useSession = (id: string) =>
  useQuery({ queryKey: salesKeys.sessionDetail(id), queryFn: ({ signal }) => api.request<CashSession>(`/cash/sessions/${id}`, { signal }) });

export function useSessionMutations() {
  const qc = useQueryClient();
  const invalidate = () => Promise.all([qc.invalidateQueries({ queryKey: ["cash"] }), qc.invalidateQueries({ queryKey: ["sales"] })]);
  return {
    open: useMutation({
      mutationFn: (body: { cashRegisterId: string; openingFloat: number; note?: string | null }) => api.request<CashSession>("/cash/sessions", { method: "POST", body }),
      onSuccess: invalidate,
    }),
    close: useMutation({
      mutationFn: ({ id, ...body }: { id: string; counts: { paymentMethodId: string; declaredAmount: number }[]; note?: string | null }) =>
        api.request<CashSession>(`/cash/sessions/${id}/close`, { method: "POST", body }),
      onSuccess: invalidate,
    }),
    validate: useMutation({
      mutationFn: ({ id, note }: { id: string; note?: string | null }) => api.request<CashSession>(`/cash/sessions/${id}/validate`, { method: "POST", body: { note } }),
      onSuccess: invalidate,
    }),
  };
}

// ---------------------------------------------------------------------------
// Panier
// ---------------------------------------------------------------------------

export const useCurrentCart = () => useQuery({ queryKey: salesKeys.currentCart, queryFn: ({ signal }) => api.request<Cart>("/carts/current", { signal }) });
export const useCartList = () => useQuery({ queryKey: salesKeys.carts, queryFn: ({ signal }) => api.request<CartSummary[]>("/carts", { signal }) });

export const usePosSearch = (q: string) =>
  useQuery({
    queryKey: ["pos", "products", q],
    queryFn: ({ signal }) => api.request<PosProduct[]>(`/pos/products?q=${encodeURIComponent(q)}`, { signal }),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
  });

/**
 * Chaque modification renvoie le panier complet, recalculé par l'API : il remplace directement le panier
 * en cours dans le cache (pas d'aller-retour supplémentaire).
 */
export function useCartMutations() {
  const qc = useQueryClient();
  const setCart = (cart: Cart) => {
    qc.setQueryData(salesKeys.currentCart, cart);
    void qc.invalidateQueries({ queryKey: salesKeys.carts });
  };
  const m = <V,>(fn: (v: V) => Promise<Cart>) => useMutation({ mutationFn: fn, onSuccess: setCart });
  return {
    addItem: m(({ cartId, productId, quantity = 1 }: { cartId: string; productId: string; quantity?: number }) =>
      api.request<Cart>(`/carts/${cartId}/items`, { method: "POST", body: { productId, quantity } }),
    ),
    updateItem: m(({ cartId, itemId, ...body }: { cartId: string; itemId: string; quantity?: number; unitPrice?: number; discount?: DiscountInput | null }) =>
      api.request<Cart>(`/carts/${cartId}/items/${itemId}`, { method: "PATCH", body }),
    ),
    removeItem: m(({ cartId, itemId }: { cartId: string; itemId: string }) => api.request<Cart>(`/carts/${cartId}/items/${itemId}`, { method: "DELETE" })),
    clear: m((cartId: string) => api.request<Cart>(`/carts/${cartId}/items`, { method: "DELETE" })),
    update: m(({ cartId, ...body }: { cartId: string; customerId?: string | null; label?: string | null; status?: "OPEN" | "ON_HOLD"; discount?: DiscountInput | null }) =>
      api.request<Cart>(`/carts/${cartId}`, { method: "PATCH", body }),
    ),
    create: m(() => api.request<Cart>("/carts", { method: "POST" })),
    abandon: m((cartId: string) => api.request<Cart>(`/carts/${cartId}/abandon`, { method: "POST" })),
    approveDiscount: m(({ cartId, login, password }: { cartId: string; login: string; password: string }) =>
      api.request<Cart>(`/carts/${cartId}/discount-approval`, { method: "POST", body: { login, password } }),
    ),
    checkout: useMutation({
      mutationFn: ({ cartId, ...body }: CheckoutInput & { cartId: string }) => api.request<Sale>(`/carts/${cartId}/checkout`, { method: "POST", body }),
      onSuccess: () =>
        Promise.all([
          qc.invalidateQueries({ queryKey: ["carts"] }),
          qc.invalidateQueries({ queryKey: ["cash"] }),
          qc.invalidateQueries({ queryKey: ["sales"] }),
          qc.invalidateQueries({ queryKey: ["pos"] }),
          qc.invalidateQueries({ queryKey: ["products"] }),
          qc.invalidateQueries({ queryKey: ["partners"] }),
        ]),
    }),
  };
}

// ---------------------------------------------------------------------------
// Ventes
// ---------------------------------------------------------------------------

export function saleQueryString(params: SaleListParams) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  return s.toString();
}

export const useSales = (params: SaleListParams) =>
  useQuery({
    queryKey: salesKeys.sales(params),
    queryFn: ({ signal }) => api.request<Page<SaleListItem> & { summary: { total: number; paid: number; due: number } }>(`/sales?${saleQueryString(params)}`, { signal }),
    placeholderData: keepPreviousData,
  });

export const useSale = (id: string) => useQuery({ queryKey: salesKeys.sale(id), queryFn: ({ signal }) => api.request<Sale>(`/sales/${id}`, { signal }) });
