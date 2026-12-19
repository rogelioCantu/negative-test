import { test } from "node:test";
import assert from "node:assert/strict";
import { orderTotal, applyDiscount, parseCoupon, parseQuantity } from "./orders.ts";

test("totals an order", () => {
  assert.equal(orderTotal([{ sku: "A", price: 2.5, quantity: 2 }]), 5);
});

test("applies a discount", () => {
  assert.equal(applyDiscount(100, 10), 90);
});

test("parses a coupon", () => {
  assert.equal(parseCoupon("SAVE-10"), 10);
});

test("parses a quantity", () => {
  assert.equal(parseQuantity("3"), 3);
});
