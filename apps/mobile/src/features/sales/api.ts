import type { CheckoutInput, DiscountInput } from "@micka/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Sale } from "@/features/data";
import { api } from "@/lib/api-client";

/**
 * Caisse mobile (étape 4a) : session de caisse, panier, encaissement.
 * Mêmes routes et mêmes réponses que la caisse du Web ; le panier est enregistré sur le serveur
 * à chaque modification (il survit à une fermeture de l'application) et tous les totaux sont calculés par l'API.
 */

// ---------------------------------------------------------------------------
// Types (sous-ensemble des réponses de l'API utilisé par le mobile)
// ---------------------------------------------------------------------------

export interface SessionMethod {
  paymentMethodId: string;
  name: string;
  kind: "CASH" | "MOBILE_MONEY" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
  requiresReference: boolean;
  isActive: boolean;
}

export interface CashSession {
  id: string;
  status: "OPEN" | "CLOSED" | "VALIDATED";
  openedAt: string;
  cashRegister: { id: string; name: string };
  methods: SessionMethod[];
  salesCount: number;
  salesTotal: number;
}

export interface CurrentSessionInfo {
  session: CashSession | null;
  /** Dernière session clôturée automatiquement (message à l'ouverture suivante). */
  lastAutoClosed: { id: string; closedAt: string; cashRegister: string } | null;
  /** Entre 23 h 55 et minuit : ouverture impossible. */
  cashDayOver: boolean;
}

export interface RegisterOption {
  id: string;
  name: string;
  openSession: { id: string; openedAt: string; openedBy: { id: string; fullName: string } } | null;
}

export interface CartLine {
  id: string;
  /** Article du stock ou prestation (la prestation crée sa fiche de suivi à la validation). */
  kind: "product" | "service";
  service: { id: string; name: string; category: string | null; price: number; archived: boolean } | null;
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
  /** Stock disponible (null : stock non suivi). */
  available: number | null;
  insufficientStock: boolean;
}

export interface Cart {
  id: string;
  status: "OPEN" | "ON_HOLD" | "CONVERTED" | "ABANDONED";
  quoteId: string | null;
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

export interface PosProduct {
  id: string;
  /** Résultat de recherche : article ou prestation du catalogue des services. */
  kind: "product" | "service";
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
  /** Code-barres ou référence identique à la recherche. */
  exact: boolean;
}

/** Nom affiché d'une ligne du panier (article ou prestation). */
export const lineName = (l: CartLine) => l.product?.name ?? l.service?.name ?? "Article supprimé";
/** Ligne retirée de la vente (article archivé ou prestation désactivée). */
export const lineArchived = (l: CartLine) => !!(l.product?.archived || l.service?.archived);

export const cashKeys = {
  session: ["cash", "current"] as const,
  registers: ["cash", "registers"] as const,
  currentCart: ["carts", "current"] as const,
};

// ---------------------------------------------------------------------------
// Session de caisse
// ---------------------------------------------------------------------------

export const useCurrentSessionInfo = () =>
  useQuery({
    queryKey: cashKeys.session,
    queryFn: ({ signal }) => api.request<CurrentSessionInfo>("/cash/sessions/current", { signal }),
    // La caisse se ferme seule à 23 h 55 : l'écran suit sans action de l'utilisateur.
    refetchInterval: 60_000,
  });

export const useRegisters = (enabled: boolean) =>
  useQuery({ queryKey: cashKeys.registers, queryFn: ({ signal }) => api.request<RegisterOption[]>("/cash/registers", { signal }), enabled });

export function useOpenSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { cashRegisterId: string; openingFloat: number }) => api.request<CashSession>("/cash/sessions", { method: "POST", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cash"] }),
  });
}

// ---------------------------------------------------------------------------
// Panier
// ---------------------------------------------------------------------------

export const useCurrentCart = (enabled = true) =>
  useQuery({ queryKey: cashKeys.currentCart, queryFn: ({ signal }) => api.request<Cart>("/carts/current", { signal }), enabled });

export const searchPos = (q: string, signal?: AbortSignal) => api.request<PosProduct[]>(`/pos/products?q=${encodeURIComponent(q)}`, { signal });

export const usePosSearch = (q: string) =>
  useQuery({
    queryKey: ["pos", "products", q],
    queryFn: ({ signal }) => searchPos(q, signal),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
  });

/**
 * Chaque modification renvoie le panier complet, recalculé par l'API : il remplace directement le panier
 * en cours dans le cache (pas d'aller-retour supplémentaire).
 */
export function useCartMutations() {
  const qc = useQueryClient();
  const setCart = (cart: Cart) => qc.setQueryData(cashKeys.currentCart, cart);
  const m = <V>(fn: (v: V) => Promise<Cart>) => useMutation({ mutationFn: fn, onSuccess: setCart });
  return {
    addItem: m(({ cartId, productId, serviceId, quantity = 1 }: { cartId: string; productId?: string; serviceId?: string; quantity?: number }) =>
      api.request<Cart>(`/carts/${cartId}/items`, { method: "POST", body: { productId, serviceId, quantity } }),
    ),
    updateItem: m(({ cartId, itemId, ...body }: { cartId: string; itemId: string; quantity?: number; discount?: DiscountInput | null }) =>
      api.request<Cart>(`/carts/${cartId}/items/${itemId}`, { method: "PATCH", body }),
    ),
    removeItem: m(({ cartId, itemId }: { cartId: string; itemId: string }) => api.request<Cart>(`/carts/${cartId}/items/${itemId}`, { method: "DELETE" })),
    clear: m((cartId: string) => api.request<Cart>(`/carts/${cartId}/items`, { method: "DELETE" })),
    update: m(({ cartId, ...body }: { cartId: string; customerId?: string | null; discount?: DiscountInput | null }) =>
      api.request<Cart>(`/carts/${cartId}`, { method: "PATCH", body }),
    ),
    approveDiscount: m(({ cartId, login, password }: { cartId: string; login: string; password: string }) =>
      api.request<Cart>(`/carts/${cartId}/discount-approval`, { method: "POST", body: { login, password } }),
    ),
    checkout: useMutation({
      mutationFn: ({ cartId, ...body }: CheckoutInput & { cartId: string }) => api.request<Sale>(`/carts/${cartId}/checkout`, { method: "POST", body }),
      // Sans attendre : l'écran de confirmation s'affiche aussitôt, les listes se rechargent derrière
      // (sinon l'encaissement montrerait un instant « panier vide » avant de changer d'écran).
      onSuccess: () => {
        for (const queryKey of [["carts"], ["cash"], ["sales"], ["pos"], ["products"], ["partners"], ["dashboard"], ["services"]]) void qc.invalidateQueries({ queryKey });
      },
    }),
  };
}

/** Billets proposés pour le montant remis en espèces (au-dessus du montant à payer). */
export function tenderSuggestions(amount: number): number[] {
  const steps = [5000, 10000, 20000, 50000, 100000];
  const values = new Set<number>([amount]);
  for (const step of steps) values.add(Math.ceil(amount / step) * step);
  return [...values].filter((v) => v >= amount).sort((a, b) => a - b).slice(0, 4);
}

/** Quantité affichée : « 2 », « 1,5 ». */
export const formatQty = (q: number) => String(Math.round(q * 1000) / 1000).replace(".", ",");
