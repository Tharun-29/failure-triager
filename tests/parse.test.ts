import { describe, it, expect } from "vitest";
import {
  parseTriageResponse,
  extractJsonObject,
  TriageParseError,
} from "../src/parse.js";

const VALID = {
  category: "product_bug",
  confidence: 0.82,
  explanation: "The add-to-cart button has no handler, so the count never updates.",
  bugReport: {
    title: "Add to cart does not increment the counter",
    steps: ["Open the page", "Click 'Add to cart'", "Observe the counter"],
    expected: "The counter shows 1",
    actual: "The counter shows 0",
    severity: "high",
  },
};

describe("extractJsonObject", () => {
  it("extracts a bare object", () => {
    expect(extractJsonObject('{"a":1}')).toBe('{"a":1}');
  });

  it("extracts from a json fence", () => {
    const text = "Here you go:\n```json\n{\"a\":1}\n```\nThanks";
    expect(JSON.parse(extractJsonObject(text))).toEqual({ a: 1 });
  });

  it("extracts an object embedded in prose with trailing braces", () => {
    const text = 'Result: {"a": {"b": 2}} and some note } about braces';
    expect(JSON.parse(extractJsonObject(text))).toEqual({ a: { b: 2 } });
  });

  it("ignores braces inside strings", () => {
    const text = '{"msg":"a } brace in a string"}';
    expect(JSON.parse(extractJsonObject(text))).toEqual({
      msg: "a } brace in a string",
    });
  });

  it("throws when there is no object", () => {
    expect(() => extractJsonObject("no json here")).toThrow(TriageParseError);
  });

  it("throws on an unbalanced object", () => {
    expect(() => extractJsonObject('{"a": 1')).toThrow(TriageParseError);
  });
});

describe("parseTriageResponse", () => {
  it("parses a valid response", () => {
    const result = parseTriageResponse(JSON.stringify(VALID));
    expect(result.category).toBe("product_bug");
    expect(result.bugReport.severity).toBe("high");
  });

  it("parses a valid response inside a fence", () => {
    const result = parseTriageResponse("```json\n" + JSON.stringify(VALID) + "\n```");
    expect(result.confidence).toBeCloseTo(0.82);
  });

  it("throws on invalid JSON with a helpful message", () => {
    expect(() => parseTriageResponse("{not json}")).toThrow(/not valid JSON/i);
  });

  it("throws on a bad category and names the field", () => {
    const bad = { ...VALID, category: "unknown" };
    try {
      parseTriageResponse(JSON.stringify(bad));
      throw new Error("expected to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(TriageParseError);
      expect((err as Error).message).toContain("category");
    }
  });

  it("throws when confidence is out of range", () => {
    const bad = { ...VALID, confidence: 2 };
    expect(() => parseTriageResponse(JSON.stringify(bad))).toThrow(/confidence/i);
  });

  it("throws when a nested required field is missing", () => {
    const bad = { ...VALID, bugReport: { ...VALID.bugReport, steps: [] } };
    expect(() => parseTriageResponse(JSON.stringify(bad))).toThrow(/steps/i);
  });
});
