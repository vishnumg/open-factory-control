import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Markdown } from "./components/Markdown";

describe("markdown messages", () => {
  it("renders headings, lists, tables and inline code", () => {
    const text = "## Plan\n\n- one\n- **two**\n\n| a | b |\n|---|---|\n| 1 | `x` |\n";
    const { container } = render(<Markdown text={text} />);
    expect(container.querySelector("h2")?.textContent).toBe("Plan");
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("strong")?.textContent).toBe("two");
    expect(container.querySelector(".md-table table td code")?.textContent).toBe("x");
  });

  it("highlights fenced code and offers a copy button", () => {
    const { container } = render(<Markdown text={"```rust\nfn main() {}\n```"} />);
    expect(container.querySelector(".md-code-head")?.textContent).toContain("rust");
    expect(container.querySelector("button[aria-label='Copy code']")).toBeTruthy();
    expect(container.querySelector("pre code .hljs-keyword")?.textContent).toBe("fn");
  });

  it("opens links in a new tab and drops unsafe ones", () => {
    const { container } = render(<Markdown text={"[ok](https://example.com) [bad](javascript:alert(1))"} />);
    const links = [...container.querySelectorAll("a")];
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer");
    expect(links[1].getAttribute("href") ?? "").not.toContain("javascript");
  });

  it("never renders raw HTML", () => {
    const { container } = render(<Markdown text={'<img src=x onerror="alert(1)"><script>alert(1)</script> hi'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });

  it("keeps typed line breaks in human messages", () => {
    const { container } = render(<Markdown text={"line one\nline two"} human />);
    expect(container.querySelector("br")).toBeTruthy();
  });
});
