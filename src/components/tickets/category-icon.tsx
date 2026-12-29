import { Building2, FileText, KeyRound, Laptop, Lock, Package, Wifi, Wrench } from "lucide-react";

type IconProps = { size: number; className?: string };
const draw = {
  laptop: (p: IconProps) => <Laptop {...p} aria-hidden="true" />,
  package: (p: IconProps) => <Package {...p} aria-hidden="true" />,
  "key-round": (p: IconProps) => <KeyRound {...p} aria-hidden="true" />,
  wifi: (p: IconProps) => <Wifi {...p} aria-hidden="true" />,
  wrench: (p: IconProps) => <Wrench {...p} aria-hidden="true" />,
  lock: (p: IconProps) => <Lock {...p} aria-hidden="true" />,
  "building-2": (p: IconProps) => <Building2 {...p} aria-hidden="true" />,
};
const fallback = (p: IconProps) => <FileText {...p} aria-hidden="true" />;

// The icon of a request type is a name in the database (a lucide icon name). Only these names are drawn. A Map has no
// inherited names (like "constructor"), and a new or unknown name gets a plain document icon instead of breaking the page.
const ICONS = new Map<string, (p: IconProps) => React.ReactElement>(Object.entries(draw));

export function CategoryIcon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  return (ICONS.get(name) ?? fallback)({ size, className });
}
