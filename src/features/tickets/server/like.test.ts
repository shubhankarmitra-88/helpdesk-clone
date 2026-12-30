import { describe, expect, it } from "vitest";
import { escapeLike, ilike } from "@/features/tickets/server/like";

describe("escapeLike (text that goes inside a LIKE pattern)", () => {
  it("leaves ordinary text as it is", () => {
    expect(escapeLike("laptop keeps freezing")).toBe("laptop keeps freezing");
    expect(escapeLike("TN-000028")).toBe("TN-000028");
    expect(escapeLike("")).toBe("");
    expect(escapeLike("ünïcödé \u{1F600} 'quotes' \"double\"")).toBe("ünïcödé \u{1F600} 'quotes' \"double\"");
  });

  it("puts a backslash before % and _ so they mean themselves", () => {
    expect(escapeLike("100%")).toBe("100\\%");
    expect(escapeLike("a_b")).toBe("a\\_b");
    expect(escapeLike("%_%")).toBe("\\%\\_\\%");
  });

  it("escapes the backslash itself first, so an escape cannot be forged", () => {
    expect(escapeLike("\\")).toBe("\\\\");
    expect(escapeLike("\\%")).toBe("\\\\\\%"); // backslash, then percent: both escaped
    expect(escapeLike("a\\_b")).toBe("a\\\\\\_b");
  });

  it("escapes every occurrence, not only the first", () => {
    expect(escapeLike("5% off, 10% off, 15% off")).toBe("5\\% off, 10\\% off, 15\\% off");
    expect(escapeLike("a_b_c_d")).toBe("a\\_b\\_c\\_d");
  });
});

describe("ilike (the one safe way to search text in a query)", () => {
  it("builds a case-insensitive 'contains' with the wildcards escaped", () => {
    expect(ilike("Wi-Fi")).toEqual({ contains: "Wi-Fi", mode: "insensitive" });
    expect(ilike("100%_\\")).toEqual({ contains: "100\\%\\_\\\\", mode: "insensitive" });
  });
});
