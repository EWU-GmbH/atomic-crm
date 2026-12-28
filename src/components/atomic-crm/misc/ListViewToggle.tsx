import { LayoutGrid, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ListViewMode = "grid" | "list";

interface ListViewToggleProps {
  mode: ListViewMode;
  onChange: (mode: ListViewMode) => void;
  gridLabel?: string;
  listLabel?: string;
}

export const ListViewToggle = ({
  mode,
  onChange,
  gridLabel = "Kachelansicht",
  listLabel = "Listenansicht",
}: ListViewToggleProps) => (
  <div
    className="inline-flex items-center rounded-md border bg-background p-0.5"
    role="group"
    aria-label="Ansicht wechseln"
  >
    <Button
      type="button"
      variant={mode === "grid" ? "secondary" : "ghost"}
      size="icon"
      className={cn("h-7 w-7", mode === "grid" && "shadow-none")}
      onClick={() => onChange("grid")}
      aria-label={gridLabel}
      aria-pressed={mode === "grid"}
      title={gridLabel}
    >
      <LayoutGrid className="h-4 w-4" />
    </Button>
    <Button
      type="button"
      variant={mode === "list" ? "secondary" : "ghost"}
      size="icon"
      className={cn("h-7 w-7", mode === "list" && "shadow-none")}
      onClick={() => onChange("list")}
      aria-label={listLabel}
      aria-pressed={mode === "list"}
      title={listLabel}
    >
      <List className="h-4 w-4" />
    </Button>
  </div>
);
