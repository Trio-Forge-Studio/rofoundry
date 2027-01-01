import type { Provider } from "@rofoundry/contracts";
import codex from "./assets/codex.png";
import claude from "./assets/claude.svg";

export function ProviderMark({ id, size = 20 }: { id: Provider; size?: number }) {
  if (id === "claude")
    return <img width={size} height={size} className="shrink-0" alt="" src={claude} />;
  return (
    <span
      aria-hidden="true"
      className="inline-block size-(--size) shrink-0 bg-current mask-(image:--mark) mask-contain mask-center mask-no-repeat"
      style={{ "--size": size + "px", "--mark": `url("${codex}")` }}
    />
  );
}
