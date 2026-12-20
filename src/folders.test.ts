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
