import { describe, expect, it } from "vitest";
import { formatCurrency, formatSignedCurrency, formatTransactionAmount, parseMoney } from "@/lib/utils";

describe("formatCurrency", () => {
  it("always shows cents", () => {
    expect(formatCurrency(1234.5)).toBe("$1,234.50");
    expect(formatCurrency(12)).toBe("$12.00");
    expect(formatCurrency(-45)).toBe("-$45.00");
  });

  it("never shows negative zero", () => {
    expect(formatCurrency(-0)).toBe("$0.00");
  });
});

describe("parseMoney", () => {
  it("reads dollar signs, commas, and spaces", () => {
    expect(parseMoney("$1,200.50")).toBe(1200.5);
    expect(parseMoney(" 45 ")).toBe(45);
    expect(parseMoney("12.345")).toBe(12.35);
  });

  it("reads blank, unreadable, and negative input as 0", () => {
    expect(parseMoney("")).toBe(0);
    expect(parseMoney("abc")).toBe(0);
    expect(parseMoney("-50")).toBe(0);
  });
});

describe("formatTransactionAmount", () => {
  it("shows money out with a minus and money in with a plus", () => {
    expect(formatTransactionAmount(45)).toBe("-$45.00");
    expect(formatTransactionAmount(-1200)).toBe("+$1,200.00");
    expect(formatTransactionAmount(0)).toBe("$0.00");
  });
});

describe("formatSignedCurrency", () => {
  it("adds a plus to positive totals only", () => {
    expect(formatSignedCurrency(120)).toBe("+$120.00");
    expect(formatSignedCurrency(-45)).toBe("-$45.00");
    expect(formatSignedCurrency(0)).toBe("$0.00");
  });
});
