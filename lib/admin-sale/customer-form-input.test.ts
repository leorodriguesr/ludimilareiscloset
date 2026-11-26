import assert from "node:assert/strict";
import test from "node:test";
import { phoneDigits, phoneFmt, whatsappChatUrl } from "@/lib/admin-sale/customer-form-input";

test("cola do WhatsApp ignora o +55 e mantém o DDD", () => {
  assert.equal(phoneDigits("+55 62 98189-5559"), "62981895559");
  assert.equal(phoneFmt(phoneDigits("+55 62 98189-5559")), "(62) 98189-5559");
  assert.equal(phoneDigits("55 62 98189-5559"), "62981895559");
  assert.equal(phoneDigits("+55 (62) 98189-5559"), "62981895559");
});

test("DDD 55 digitado sem código do país permanece", () => {
  assert.equal(phoneDigits("55991234567"), "55991234567");
  assert.equal(phoneDigits("+55 55 99123-4567"), "55991234567");
});

test("número já sem código do país não muda", () => {
  assert.equal(phoneDigits("(62) 98189-5559"), "62981895559");
  assert.equal(phoneDigits("6281895559"), "6281895559");
});

test("link do WhatsApp usa o DDD e ignora o +55", () => {
  assert.equal(whatsappChatUrl("+55 62 98189-5559"), "https://wa.me/5562981895559");
  assert.equal(whatsappChatUrl("(62) 98189-5559"), "https://wa.me/5562981895559");
  assert.equal(whatsappChatUrl("123"), null);
});
