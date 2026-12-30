import { useMessages } from "../i18n/runtime.ts";
import { Search } from "../icons.tsx";
import { typeFilters, type TypeFilter } from "./catalogModel.ts";

export function CatalogEmpty({
  kind,
  onClear,
}: {
  kind: Exclude<TypeFilter, "models">;
  onClear?: (() => void) | undefined;
}) {
  const t = useMessages();
  const Icon = (onClear ? Search : typeFilters.find(({ value }) => value === kind)?.Icon) ?? Search;
  return (
    <div className="m5-catalog-empty">
      <Icon size={32} strokeWidth={1.5} aria-hidden />
      <p className="text-sm font-medium text-ink" role="status">
        {onClear ? (kind === "ui" ? t.assets.noUI : t.assets.noAssets) : t.assets.empty[kind]}
      </p>
      {onClear && (
        <button type="button" className="secondary" onClick={onClear}>
          {kind === "ui" ? t.assets.clearSearch : t.assets.clearFilters}
        </button>
      )}
    </div>
  );
}
