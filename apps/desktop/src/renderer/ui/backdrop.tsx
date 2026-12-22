import { Dialog } from "@base-ui/react/dialog";
import { useLayoutEffect } from "react";

import { dimCaption } from "../appearance.ts";

export function Backdrop({ forceRender = false }: { readonly forceRender?: boolean }) {
  useLayoutEffect(dimCaption, []);
  return <Dialog.Backdrop forceRender={forceRender} className="dialog-backdrop" />;
}
