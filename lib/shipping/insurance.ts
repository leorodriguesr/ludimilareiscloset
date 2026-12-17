/** Valor mínimo de seguro para PAC e SEDEX (Correios via SuperFrete). */
export const SUPERFRETE_MIN_INSURANCE_PAC_SEDEX_BRL = 25.63;

/** Valor mínimo de seguro para Mini Envios. */
export const SUPERFRETE_MIN_INSURANCE_MINI_BRL = 12.82;

const MIN_BY_SERVICE: Record<number, number> = {
  1: SUPERFRETE_MIN_INSURANCE_PAC_SEDEX_BRL,
  2: SUPERFRETE_MIN_INSURANCE_PAC_SEDEX_BRL,
  17: SUPERFRETE_MIN_INSURANCE_MINI_BRL,
};

/** Jadlog e Loggi exigem que insurance_value = total declarado em products[]. */
const EXACT_INSURANCE_SERVICES = new Set([3, 31]);

/**
 * Envio não comercial recusa seguro acima deste valor (E-CRT-0001).
 * Loggi e Jadlog usam a soma das peças como seguro, então a declaração também entra no teto.
 */
export const NON_COMMERCIAL_MAX_INSURANCE_BRL = 1000;

/** Melhor Envio e SuperFrete recusam unitary_value 0 (brinde, cortesia). */
export const MIN_DECLARED_UNIT_VALUE_BRL = 0.01;

export function declaredUnitValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return MIN_DECLARED_UNIT_VALUE_BRL;
  return Math.round(value * 100) / 100;
}

export function declaredProductsTotal(
  products: { unitary_value: number; quantity: number }[]
): number {
  const total = products.reduce(
    (sum, product) => sum + product.unitary_value * product.quantity,
    0
  );
  return Math.round(total * 100) / 100;
}

/**
 * Reduz o valor declarado das peças para o seguro não comercial caber em R$ 1.000.
 * A soma final fica igual ou abaixo do teto, para Loggi/Jadlog continuarem com seguro = declaração.
 */
export function capNonCommercialDeclaredProducts<
  T extends { unitary_value: number; quantity: number },
>(products: T[]): T[] {
  const declaredTotal = declaredProductsTotal(products);
  if (products.length === 0 || declaredTotal <= NON_COMMERCIAL_MAX_INSURANCE_BRL) {
    return products;
  }

  const max = NON_COMMERCIAL_MAX_INSURANCE_BRL;
  const scaled = products.map((product) => ({ ...product }));
  let used = 0;

  for (let i = 0; i < scaled.length - 1; i++) {
    const product = scaled[i]!;
    const qty = product.quantity > 0 ? product.quantity : 1;
    const share = (product.unitary_value * qty) / declaredTotal;
    const lineBudget = Math.floor(share * max * 100) / 100;
    let unitary = Math.floor((lineBudget / qty) * 100) / 100;
    if (unitary < MIN_DECLARED_UNIT_VALUE_BRL) unitary = MIN_DECLARED_UNIT_VALUE_BRL;
    product.unitary_value = unitary;
    used = Math.round((used + unitary * qty) * 100) / 100;
  }

  const last = scaled[scaled.length - 1]!;
  const lastQty = last.quantity > 0 ? last.quantity : 1;
  const remaining = Math.max(0, Math.round((max - used) * 100) / 100);
  let lastUnit = Math.floor((remaining / lastQty) * 100) / 100;
  if (lastUnit < MIN_DECLARED_UNIT_VALUE_BRL) lastUnit = MIN_DECLARED_UNIT_VALUE_BRL;
  const projected = Math.round((used + lastUnit * lastQty) * 100) / 100;
  if (projected > max) {
    lastUnit = Math.floor((Math.max(0, max - used) / lastQty) * 100) / 100;
    if (lastUnit < MIN_DECLARED_UNIT_VALUE_BRL) lastUnit = MIN_DECLARED_UNIT_VALUE_BRL;
  }
  last.unitary_value = lastUnit;

  let overflowCents = Math.round((declaredProductsTotal(scaled) - max) * 100);
  for (let i = scaled.length - 1; i >= 0 && overflowCents > 0; i--) {
    const product = scaled[i]!;
    const qty = product.quantity > 0 ? product.quantity : 1;
    const currentCents = Math.round(product.unitary_value * 100);
    const minCents = Math.round(MIN_DECLARED_UNIT_VALUE_BRL * 100);
    const reduciblePerUnit = currentCents - minCents;
    if (reduciblePerUnit <= 0) continue;
    const reducePerUnit = Math.min(reduciblePerUnit, Math.floor(overflowCents / qty));
    if (reducePerUnit <= 0) continue;
    product.unitary_value = (currentCents - reducePerUnit) / 100;
    overflowCents -= reducePerUnit * qty;
  }

  return scaled;
}

/** Limita o seguro por peça para a soma do envio não passar de R$ 1.000. */
export function capNonCommercialProductInsurance<
  T extends { insurance_value?: number; quantity: number },
>(products: T[]): T[] {
  if (products.length === 0) return products;
  const wrapped = products.map((product) => ({
    product,
    unitary_value: Math.max(0, Number(product.insurance_value) || 0),
    quantity: product.quantity,
  }));
  return capNonCommercialDeclaredProducts(wrapped).map((line) => ({
    ...line.product,
    quantity: line.quantity,
    insurance_value: line.unitary_value,
  }));
}

/**
 * Loggi/Jadlog exigem o seguro igual à soma declarada (já limitada a R$ 1.000).
 * Nos demais, mantém o valor pedido quando ele já cobre a declaração,
 * também com teto de R$ 1.000 em envio não comercial.
 */
export function insuranceMatchingDeclaration(
  serviceId: number,
  declaredTotal: number,
  requested: number
): number {
  const declared = Math.min(
    Math.max(0, declaredTotal),
    NON_COMMERCIAL_MAX_INSURANCE_BRL
  );
  if (EXACT_INSURANCE_SERVICES.has(serviceId)) {
    return Math.round(declared * 100) / 100;
  }
  const base = Number.isFinite(requested) ? Math.max(0, requested) : 0;
  const matched = Math.round(Math.max(base, declared) * 100) / 100;
  return Math.min(matched, NON_COMMERCIAL_MAX_INSURANCE_BRL);
}

export function minInsuranceForService(serviceId: number): number | null {
  return MIN_BY_SERVICE[serviceId] ?? null;
}

export function serviceLabelForInsurance(serviceId: number): string {
  switch (serviceId) {
    case 1:
      return "PAC";
    case 2:
      return "SEDEX";
    case 17:
      return "Mini Envios";
    case 3:
      return "Jadlog";
    case 31:
      return "Loggi";
    default:
      return `serviço ${serviceId}`;
  }
}

/**
 * Normaliza seguro para SuperFrete e Melhor Envio.
 * - Abaixo do mínimo (PAC/SEDEX/Mini): sem seguro (`null`).
 * - Acima de R$ 1.000: teto do envio não comercial, em qualquer transportadora.
 * - Jadlog/Loggi: seguro = total declarado, já limitado a esse teto.
 */
export function normalizeSuperfreteInsurance(
  declaredValue: number,
  serviceId?: number
): {
  insuranceValue: number | null;
  useInsurance: boolean;
} {
  const rounded = Math.min(
    NON_COMMERCIAL_MAX_INSURANCE_BRL,
    Math.max(0, Math.round(declaredValue * 100) / 100)
  );
  if (rounded <= 0) {
    return { insuranceValue: null, useInsurance: false };
  }

  if (serviceId != null && EXACT_INSURANCE_SERVICES.has(serviceId)) {
    return { insuranceValue: rounded, useInsurance: true };
  }

  const minimum =
    serviceId != null ? minInsuranceForService(serviceId) : SUPERFRETE_MIN_INSURANCE_PAC_SEDEX_BRL;

  if (minimum != null && rounded < minimum) {
    return { insuranceValue: null, useInsurance: false };
  }

  return { insuranceValue: rounded, useInsurance: true };
}
