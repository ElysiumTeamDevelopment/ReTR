import type { LogoVariant } from "../../api/types";

export interface LogoColorway {
  id: LogoVariant;
  label: string;
  descRu: string;
  descEn: string;
  bg: string;
  stroke: string;
  spine: string;
  bowl: string;
  leg: string;
}

export const DEFAULT_LOGO_VARIANT: LogoVariant = "d6";

export const LOGO_VARIANTS: readonly LogoColorway[] = [
  {
    id: "d1",
    label: "D1 · Steel & Ice",
    descRu: "Холодная сталь в тон Obsidian",
    descEn: "Cool steel slate matching Obsidian",
    bg: "#131720",
    stroke: "#2a3342",
    spine: "#526e91",
    bowl: "#cfd9e8",
    leg: "#7c9ec7",
  },
  {
    id: "d2",
    label: "D2 · Graphite & Silver",
    descRu: "Чистый нейтральный монохром",
    descEn: "Clean neutral monochrome",
    bg: "#141417",
    stroke: "#2c2d33",
    spine: "#646a75",
    bowl: "#d8dbe0",
    leg: "#959ca8",
  },
  {
    id: "d3",
    label: "D3 · Teal & Slate",
    descRu: "Приглушённый петроль",
    descEn: "Muted petrol teal",
    bg: "#12181a",
    stroke: "#26363a",
    spine: "#487578",
    bowl: "#cde0df",
    leg: "#6fa6a3",
  },
  {
    id: "d4",
    label: "D4 · Amber & Smoke",
    descRu: "Графит и приглушённая латунь",
    descEn: "Graphite and muted brass",
    bg: "#151518",
    stroke: "#2e2d31",
    spine: "#606875",
    bowl: "#d6dae2",
    leg: "#c29a5b",
  },
  {
    id: "d5",
    label: "D5 · Sage & Ash",
    descRu: "Спокойный шалфей",
    descEn: "Calm sage green",
    bg: "#131816",
    stroke: "#27352e",
    spine: "#526761",
    bowl: "#d0ddd6",
    leg: "#6fa384",
  },
  {
    id: "d6",
    label: "D6 · Terracotta & Slate",
    descRu: "Сдержанный терракотовый акцент",
    descEn: "Restrained warm terracotta accent",
    bg: "#161417",
    stroke: "#322b31",
    spine: "#5b6678",
    bowl: "#d6dae2",
    leg: "#bd7976",
  },
] as const;

export function resolveLogoColorway(variant?: string | null): LogoColorway {
  return (
    LOGO_VARIANTS.find((v) => v.id === variant) ??
    LOGO_VARIANTS.find((v) => v.id === DEFAULT_LOGO_VARIANT)!
  );
}

interface RetrLogoProps {
  variant?: string | null;
  size?: number;
  className?: string;
}

/** Фирменный знак ReTR (Concept D — «стык слоёв») с выбором расцветки D1–D6. */
export function RetrLogo({ variant, size = 20, className }: RetrLogoProps) {
  const c = resolveLogoColorway(variant);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      aria-hidden="true"
      data-logo-variant={c.id}
    >
      <rect x="2" y="2" width="60" height="60" rx="13" fill={c.bg} stroke={c.stroke} strokeWidth="2" />
      <rect x="16" y="14" width="8.5" height="36" rx="3" fill={c.spine} />
      <path
        d="M24.5 14H35.5C43 14 48 18.4 48 24.8C48 31.2 43 35.6 35.5 35.6H24.5V28.2H35C38.4 28.2 40.4 26.8 40.4 24.8C40.4 22.8 38.4 21.4 35 21.4H24.5V14Z"
        fill={c.bowl}
      />
      <path d="M26.5 34.5H35.8L48.5 50H38.5L26.5 34.5Z" fill={c.leg} />
    </svg>
  );
}
