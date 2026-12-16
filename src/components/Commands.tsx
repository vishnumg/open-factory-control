// Commands to paste into a terminal on ofrd's machine. The control centre
// never changes ofrd's environment or restarts it: it shows what to run.
// Commands assume ofrd runs under scripts/ofrd-service from the ofr checkout.

export const RESTART = "ofrd-service restart";

export function Commands({ lines }: { lines: string[] }) {
  const text = lines.join("\n");
  return (
    <div className="commands">
      <pre>{text}</pre>
      <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(text)}>
        copy
      </button>
    </div>
  );
}

/** For people who don't run ofrd under ofrd-service. */
export function NoService() {
  return (
    <span className="muted" style={{ fontSize: 12 }}>
      Commands assume ofrd runs under <code>ofrd-service</code> (<code>scripts/ofrd-service install</code> in ofr).
      Otherwise set it in ofrd's environment and restart ofrd yourself.
    </span>
  );
}
