import assert from "node:assert/strict";
import test from "node:test";
import {
  capNonCommercialDeclaredProducts,
  capNonCommercialProductInsurance,
  declaredProductsTotal,
  declaredUnitValue,
  insuranceMatchingDeclaration,
  normalizeSuperfreteInsurance,
} from "@/lib/shipping/insurance";

test("brinde com preço 0 vira valor monetário mínimo", () => {
  assert.equal(declaredUnitValue(0), 0.01);
  assert.equal(declaredUnitValue(-5), 0.01);
  assert.equal(declaredUnitValue(318), 318);
});

test("Loggi usa o seguro igual à soma declarada, inclusive o brinde", () => {
  const products = [
    { unitary_value: declaredUnitValue(318), quantity: 1 },
    { unitary_value: declaredUnitValue(0), quantity: 1 },
  ];
  const declared = declaredProductsTotal(products);
  assert.equal(declared, 318.01);
  assert.equal(insuranceMatchingDeclaration(31, declared, 318), 318.01);
});

test("serviço sem seguro exato preserva o valor pedido quando ele cobre a declaração", () => {
  assert.equal(insuranceMatchingDeclaration(1, 100, 120), 120);
});

test("Correios limita o seguro não comercial a R$ 1.000 quando as peças passam disso", () => {
  assert.equal(insuranceMatchingDeclaration(1, 1500, 1500), 1000);
  assert.equal(insuranceMatchingDeclaration(2, 2500, 800), 1000);
  assert.equal(insuranceMatchingDeclaration(17, 1000.01, 1000.01), 1000);
  assert.equal(insuranceMatchingDeclaration(1, 999.99, 999.99), 999.99);
});

test("Loggi declara no máximo R$ 1.000 e o seguro acompanha essa soma", () => {
  const products = capNonCommercialDeclaredProducts([
    { name: "Vestido", unitary_value: 1200, quantity: 1 },
    { name: "Bolsa", unitary_value: 800, quantity: 1 },
  ]);
  const declared = declaredProductsTotal(products);
  assert.equal(declared, 1000);
  assert.equal(insuranceMatchingDeclaration(31, declared, 2000), 1000);
  assert.equal(products[0]?.unitary_value, 600);
  assert.equal(products[1]?.unitary_value, 400);
});

test("Loggi com quantidade maior que 1 não passa de R$ 1.000", () => {
  const products = capNonCommercialDeclaredProducts([
    { unitary_value: 500, quantity: 3 },
  ]);
  const declared = declaredProductsTotal(products);
  assert.ok(declared <= 1000);
  assert.equal(insuranceMatchingDeclaration(31, declared, 1500), declared);
});

test("qualquer transportadora normaliza o seguro no máximo a R$ 1.000", () => {
  assert.deepEqual(normalizeSuperfreteInsurance(1500), {
    insuranceValue: 1000,
    useInsurance: true,
  });
  assert.deepEqual(normalizeSuperfreteInsurance(1800, 3), {
    insuranceValue: 1000,
    useInsurance: true,
  });
  assert.deepEqual(normalizeSuperfreteInsurance(1800, 31), {
    insuranceValue: 1000,
    useInsurance: true,
  });
  assert.deepEqual(normalizeSuperfreteInsurance(10), {
    insuranceValue: null,
    useInsurance: false,
  });
});

test("o seguro por peça de qualquer envio soma no máximo R$ 1.000", () => {
  const products = capNonCommercialProductInsurance([
    { id: "a", insurance_value: 700, quantity: 1 },
    { id: "b", insurance_value: 900, quantity: 1 },
  ]);
  const total = declaredProductsTotal(
    products.map((product) => ({
      unitary_value: product.insurance_value ?? 0,
      quantity: product.quantity,
    }))
  );
  assert.equal(total, 1000);
  assert.equal(products[0]?.id, "a");
  assert.equal(products[1]?.id, "b");
});
