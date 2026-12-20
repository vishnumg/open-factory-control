import { describe, expect, it } from "vitest";
import { crumbs } from "./components/FolderPicker";
import { newFactoryDir } from "./pages/Factories";

describe("folder picker", () => {
  it("splits a path into clickable parts", () => {
    expect(crumbs("/")).toEqual([{ name: "/", path: "/" }]);
    expect(crumbs("/home/you")).toEqual([
      { name: "/", path: "/" },
      { name: "home", path: "/home" },
      { name: "you", path: "/home/you" },
    ]);
  });

  it("puts a new factory in a folder named after it", () => {
    expect(newFactoryDir("/home/you", "support")).toBe("/home/you/support");
    expect(newFactoryDir("/", "support")).toBe("/support");
  });
});

import { unexpectedAnswer } from "./api/client";

describe("an ofrd older than the control centre", () => {
  it("says so when a route is missing", () => {
    const words = unexpectedAnswer("GET", "/v1/folders?path=%2Ftmp", 404, "");
    expect(words).toContain("This ofrd is older than the control centre");
    expect(words).toContain("GET /v1/folders.");
    expect(words).toContain("ofrd-service restart");
  });

  it("keeps other answers as they are", () => {
    expect(unexpectedAnswer("GET", "/v1/folders", 502, "Bad Gateway")).toBe("ofrd answered 502: Bad Gateway");
  });
});
