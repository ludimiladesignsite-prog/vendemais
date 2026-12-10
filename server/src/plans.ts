/**
 * Planos do VendeMais (valores em centavos).
 *
 * 1 loja:      R$ 39,90/mês | trimestral R$ 107,70 total | anual R$ 382,80 total
 * Até 3 lojas: R$ 69,90/mês | trimestral R$ 188,70 total | anual R$ 670,80 total
 */

export interface Plan {
  id: string;
  name: string;
  maxStores: number;
  billing: "mensal" | "trimestral" | "anual";
  days: number;
  amountCents: number;
  monthlyCents: number;
}

export const PLANS: Plan[] = [
  { id: "solo_mensal", name: "1 loja — Mensal", maxStores: 1, billing: "mensal", days: 30, amountCents: 3990, monthlyCents: 3990 },
  { id: "solo_trimestral", name: "1 loja — Trimestral", maxStores: 1, billing: "trimestral", days: 90, amountCents: 10770, monthlyCents: 3590 },
  { id: "solo_anual", name: "1 loja — Anual", maxStores: 1, billing: "anual", days: 365, amountCents: 38280, monthlyCents: 3190 },
  { id: "multi_mensal", name: "Até 3 lojas — Mensal", maxStores: 3, billing: "mensal", days: 30, amountCents: 6990, monthlyCents: 6990 },
  { id: "multi_trimestral", name: "Até 3 lojas — Trimestral", maxStores: 3, billing: "trimestral", days: 90, amountCents: 18870, monthlyCents: 6290 },
  { id: "multi_anual", name: "Até 3 lojas — Anual", maxStores: 3, billing: "anual", days: 365, amountCents: 67080, monthlyCents: 5590 },
];

export function getPlan(planId: string): Plan | undefined {
  return PLANS.find((p) => p.id === planId);
}

export function planToJson(p: Plan) {
  return {
    id: p.id,
    name: p.name,
    maxStores: p.maxStores,
    billing: p.billing,
    days: p.days,
    amountCents: p.amountCents,
    monthlyCents: p.monthlyCents,
    price: p.amountCents / 100,
    monthlyPrice: p.monthlyCents / 100,
  };
}
