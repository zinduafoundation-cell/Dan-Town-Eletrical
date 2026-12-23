import type { ReactNode } from "react";
import { AlertCircle, LoaderCircle, PackageOpen } from "lucide-react";

type WorkspaceStateProps =
  | { type: "loading"; title?: string }
  | { type: "empty"; title: string; description?: string; action?: ReactNode }
  | { type: "error"; title: string; description: string; action?: ReactNode };

export function WorkspaceState(props: WorkspaceStateProps) {
  if (props.type === "loading") {
    return (
      <div className="workspace-state workspace-state-loading" role="status" aria-live="polite">
        <LoaderCircle size={24} aria-hidden="true" />
        <strong>{props.title ?? "Loading..."}</strong>
      </div>
    );
  }
  const Icon = props.type === "empty" ? PackageOpen : AlertCircle;
  return (
    <div className={`workspace-state workspace-state-${props.type}`} role={props.type === "error" ? "alert" : "status"}>
      <Icon size={24} aria-hidden="true" />
      <strong>{props.title}</strong>
      {props.description && <p>{props.description}</p>}
      {props.action}
    </div>
  );
}
