import type { TextSettings } from "../types/timeline";

export const TEXT_PRESET_CATEGORIES = [
  "Tous",
  "Titres",
  "Sous-titres",
  "Badges",
  "Cinéma",
  "Minimal",
] as const;

export type TextPresetCategory = (typeof TEXT_PRESET_CATEGORIES)[number];

export interface TextPreset {
  id: string;
  label: string;
  sample: string;
  category: Exclude<TextPresetCategory, "Tous">;
  y: number;
  text: TextSettings;
}

type PresetStyle = Partial<Omit<TextSettings, "content">> & { y?: number };

function makePreset(
  id: string,
  label: string,
  sample: string,
  category: TextPreset["category"],
  style: PresetStyle = {}
): TextPreset {
  const { y = 0.5, ...textStyle } = style;
  return {
    id,
    label,
    sample,
    category,
    y,
    text: {
      content: sample,
      fontFamily: "Inter",
      fontSizePct: 0.055,
      fontWeight: "bold",
      color: "#FFFFFF",
      backgroundColor: null,
      strokeColor: null,
      strokeWidth: 0,
      shadow: true,
      align: "center",
      animationIn: "fade",
      animationOut: "fade",
      ...textStyle,
    },
  };
}

export const TEXT_PRESETS: TextPreset[] = [
  makePreset("title-editorial", "Éditorial", "Une belle histoire", "Titres", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.085,
    animationIn: "slide_up",
  }),
  makePreset("title-bold", "Grand titre", "LE GRAND DÉPART", "Titres", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.1,
    animationIn: "pop",
  }),
  makePreset("title-modern", "Moderne", "NOUVEAU CHAPITRE", "Titres", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.075,
    color: "#67E8F9",
    animationIn: "slide_up",
  }),
  makePreset("title-classic", "Classique", "Notre histoire", "Titres", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.08,
    fontWeight: "normal",
  }),
  makePreset("title-outline", "Contour", "SANS LIMITES", "Titres", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.1,
    strokeColor: "#000000",
    strokeWidth: 2,
  }),
  makePreset("title-warm", "Chaleureux", "L’art du voyage", "Titres", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.075,
    color: "#FDE68A",
    y: 0.42,
  }),
  makePreset("title-clean", "Épuré", "L’instant présent", "Titres", {
    fontFamily: "Inter",
    fontSizePct: 0.07,
    fontWeight: "normal",
    shadow: false,
  }),
  makePreset("title-pop", "Pop", "C’EST PARTI !", "Titres", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.09,
    color: "#F0ABFC",
    animationIn: "pop",
  }),
  makePreset("title-travel", "Voyage", "CAP SUR L’AVENTURE", "Titres", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.085,
    color: "#BAE6FD",
    y: 0.4,
  }),
  makePreset("title-season", "Saison", "L’ÉTÉ EN COULEURS", "Titres", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.075,
    color: "#FCA5A5",
    animationIn: "slide_up",
  }),

  makePreset("subtitle-classic", "Classique", "Un moment à partager", "Sous-titres", {
    fontSizePct: 0.043,
    backgroundColor: "#000000",
    y: 0.84,
  }),
  makePreset("subtitle-soft", "Doux", "Au cœur de la ville", "Sous-titres", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.045,
    fontWeight: "normal",
    color: "#FEF3C7",
    y: 0.84,
  }),
  makePreset("subtitle-compact", "Compact", "La suite dans un instant", "Sous-titres", {
    fontSizePct: 0.038,
    backgroundColor: "#18181B",
    y: 0.88,
  }),
  makePreset("subtitle-highlight", "Surligné", "Créé avec passion", "Sous-titres", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.046,
    color: "#A7F3D0",
    backgroundColor: "#064E3B",
    y: 0.84,
  }),
  makePreset("subtitle-cream", "Crème", "Un goût d’ailleurs", "Sous-titres", {
    fontSizePct: 0.044,
    color: "#FEF3C7",
    backgroundColor: "#292524",
    y: 0.84,
  }),
  makePreset("subtitle-blue", "Bleu nuit", "Tout commence ici", "Sous-titres", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.043,
    backgroundColor: "#172554",
    y: 0.84,
  }),
  makePreset("subtitle-left", "Aligné gauche", "Quelques mots, simplement", "Sous-titres", {
    fontSizePct: 0.04,
    align: "left",
    y: 0.84,
  }),
  makePreset("subtitle-right", "Aligné droite", "La beauté du détail", "Sous-titres", {
    fontSizePct: 0.04,
    align: "right",
    color: "#E0E7FF",
    y: 0.84,
  }),
  makePreset("subtitle-mint", "Menthe", "Une journée parfaite", "Sous-titres", {
    fontSizePct: 0.042,
    color: "#A7F3D0",
    y: 0.84,
  }),
  makePreset("subtitle-shadow", "Contraste", "À ne pas oublier", "Sous-titres", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.055,
    shadow: true,
    y: 0.84,
  }),

  makePreset("badge-new", "Nouveau", "NOUVEAU", "Badges", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.05,
    color: "#09090B",
    backgroundColor: "#22D3EE",
    y: 0.2,
    animationIn: "pop",
  }),
  makePreset("badge-live", "En direct", "EN DIRECT", "Badges", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.05,
    backgroundColor: "#DC2626",
    y: 0.18,
  }),
  makePreset("badge-sale", "Promo", "−20 % AUJOURD’HUI", "Badges", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.042,
    color: "#FFFFFF",
    backgroundColor: "#7C3AED",
    y: 0.2,
  }),
  makePreset("badge-love", "Cœur", "FAIT AVEC AMOUR", "Badges", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.043,
    fontWeight: "normal",
    color: "#881337",
    backgroundColor: "#FDA4AF",
    y: 0.2,
  }),
  makePreset("badge-travel", "Voyage", "ROAD TRIP", "Badges", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.055,
    color: "#172554",
    backgroundColor: "#FDE68A",
    y: 0.2,
  }),
  makePreset("badge-vegan", "Nature", "100 % NATUREL", "Badges", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.04,
    color: "#052E16",
    backgroundColor: "#86EFAC",
    y: 0.2,
  }),
  makePreset("badge-limited", "Édition limitée", "ÉDITION LIMITÉE", "Badges", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.042,
    color: "#FEF3C7",
    backgroundColor: "#78350F",
    y: 0.2,
  }),
  makePreset("badge-location", "Localisation", "PARIS · FRANCE", "Badges", {
    fontSizePct: 0.04,
    color: "#E0F2FE",
    backgroundColor: "#0C4A6E",
    y: 0.2,
  }),
  makePreset("badge-featured", "À la une", "À LA UNE", "Badges", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.06,
    color: "#FFFFFF",
    backgroundColor: "#EA580C",
    y: 0.2,
  }),
  makePreset("badge-exclusive", "Exclusif", "EXCLUSIF", "Badges", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.043,
    color: "#F5F3FF",
    backgroundColor: "#4C1D95",
    y: 0.2,
  }),

  makePreset("cinema-opening", "Ouverture", "QUI CUT STUDIO", "Cinéma", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.095,
    backgroundColor: "#000000",
    y: 0.48,
    animationIn: "fade",
  }),
  makePreset("cinema-credit", "Générique", "UN FILM DE VOUS", "Cinéma", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.05,
    fontWeight: "normal",
    y: 0.82,
  }),
  makePreset("cinema-chapter", "Chapitre", "CHAPITRE I — LE DÉBUT", "Cinéma", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.065,
    color: "#FDE68A",
    y: 0.75,
  }),
  makePreset("cinema-date", "Date", "ÉTÉ · 2025", "Cinéma", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.038,
    fontWeight: "normal",
    color: "#E5E7EB",
    y: 0.86,
  }),
  makePreset("cinema-location", "Lieu", "CÔTE D’AZUR", "Cinéma", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.065,
    color: "#FFFFFF",
    backgroundColor: "#0F172A",
    y: 0.78,
  }),
  makePreset("cinema-quote", "Citation", "« Le voyage commence ici »", "Cinéma", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.055,
    fontWeight: "normal",
    color: "#FEF3C7",
    y: 0.76,
  }),
  makePreset("cinema-documentary", "Documentaire", "UNE HISTOIRE VRAIE", "Cinéma", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.075,
    y: 0.5,
    animationIn: "slide_up",
  }),
  makePreset("cinema-festival", "Festival", "SÉLECTION OFFICIELLE", "Cinéma", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.043,
    fontWeight: "normal",
    color: "#FDE68A",
    y: 0.85,
  }),
  makePreset("cinema-night", "Nocturne", "APRÈS MINUIT", "Cinéma", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.09,
    color: "#C4B5FD",
    y: 0.46,
  }),
  makePreset("cinema-ending", "Fin", "À BIENTÔT", "Cinéma", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.07,
    fontWeight: "normal",
    y: 0.5,
    animationIn: "fade",
  }),

  makePreset("minimal-white", "Blanc", "Un instant suffit", "Minimal", {
    fontSizePct: 0.048,
    fontWeight: "normal",
    shadow: false,
    y: 0.78,
  }),
  makePreset("minimal-small", "Petit", "EN MOUVEMENT", "Minimal", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.035,
    color: "#E5E7EB",
    y: 0.88,
  }),
  makePreset("minimal-corner", "Signature", "QUI CUT · 2025", "Minimal", {
    fontSizePct: 0.032,
    fontWeight: "normal",
    align: "right",
    color: "#D4D4D8",
    shadow: false,
    y: 0.92,
  }),
  makePreset("minimal-left", "Repère gauche", "01 / COLLECTION", "Minimal", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.035,
    align: "left",
    y: 0.12,
  }),
  makePreset("minimal-center", "Centré", "La lumière change tout", "Minimal", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.052,
    fontWeight: "normal",
    shadow: false,
    y: 0.5,
  }),
  makePreset("minimal-cyan", "Accent cyan", "UNE AUTRE PERSPECTIVE", "Minimal", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.044,
    color: "#67E8F9",
    y: 0.82,
  }),
  makePreset("minimal-label", "Repère", "MAI  ·  48°51′N", "Minimal", {
    fontFamily: "Bebas Neue",
    fontSizePct: 0.04,
    color: "#F4F4F5",
    y: 0.1,
  }),
  makePreset("minimal-quiet", "Discret", "un peu de calme", "Minimal", {
    fontFamily: "Playfair Display",
    fontSizePct: 0.043,
    fontWeight: "normal",
    color: "#E4E4E7",
    shadow: false,
    y: 0.86,
  }),
  makePreset("minimal-caption", "Légende", "La vie, tout simplement.", "Minimal", {
    fontSizePct: 0.041,
    fontWeight: "normal",
    color: "#FAFAFA",
    y: 0.82,
  }),
  makePreset("minimal-highlight", "Accent", "Le détail compte", "Minimal", {
    fontFamily: "Space Grotesk",
    fontSizePct: 0.05,
    color: "#F9A8D4",
    y: 0.76,
  }),
];
