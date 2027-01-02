import { useMessages } from "../../i18n/runtime.ts";
import { Button } from "../../ui/button.tsx";

/** A short card over the stage. It never opens a dialog and never covers the model. */
export function StageNotice({
  title,
  details,
  action,
}: {
  title: string;
  details?: string | undefined;
  action?: { label: string; run: () => void } | undefined;
}) {
  const t = useMessages();
  return (
    <div
      className="pointer-events-auto flex max-w-[440px] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-line bg-panel py-2.5 pr-2.5 pl-3.5 text-panel-ink shadow-lift"
      role="alert"
    >
      <strong className="flex-1 font-semibold">{title}</strong>
      {action && (
        <Button type="button" onClick={action.run}>
          {action.label}
        </Button>
      )}
      {details && (
        <details className="basis-full text-xs leading-normal wrap-anywhere text-panel-muted">
          <summary>{t.workspace.errorDetails}</summary>
          {details}
        </details>
      )}
    </div>
  );
}
