export type ScaleKind = "yesno" | "complaint" | "state";

export type StateScaleId = "sleep" | "concentration" | "appetite" | "generic";

const YESNO_IDS = new Set(["medication-adherence", "menstrual"]);
const STATE_IDS: Record<string, StateScaleId> = {
  "sleep-rhythm": "sleep",
  concentration: "concentration",
  "loss-of-appetite": "appetite",
};

const COMPLAINT_LABELS = ["gar nicht", "leicht", "mittel", "stark", "sehr stark"] as const;
const STATE_LABELS: Record<StateScaleId, readonly string[]> = {
  sleep: ["sehr gut", "gut", "unruhig", "schlecht", "sehr schlecht"],
  concentration: ["sehr gut", "gut", "mittel", "schlecht", "sehr schlecht"],
  appetite: ["normal", "etwas weniger", "weniger", "kaum", "fast nichts"],
  generic: ["sehr gut", "gut", "mittel", "schlecht", "sehr schlecht"],
};

/** UI-Stufe 1–5 → gespeicherter Wert, kompatibel mit der bisherigen 1–10-Skala */
const LEVEL_TO_STORED = [1, 3, 5, 8, 10] as const;

export function getScaleKind(symptomId: string, customScale?: ScaleKind | null): ScaleKind {
  if (customScale) return customScale;
  if (YESNO_IDS.has(symptomId)) return "yesno";
  if (STATE_IDS[symptomId]) return "state";
  return "complaint";
}

export function getStateScaleId(symptomId: string): StateScaleId {
  return STATE_IDS[symptomId] ?? "generic";
}

export function getScaleLabels(symptomId: string, customScale?: ScaleKind | null): string[] {
  const kind = getScaleKind(symptomId, customScale);
  if (kind === "yesno") return ["Nein", "Ja"];
  if (kind === "state") return [...STATE_LABELS[getStateScaleId(symptomId)]];
  return [...COMPLAINT_LABELS];
}

export function levelToStored(level: number, kind: ScaleKind): number {
  if (kind === "yesno") return level <= 1 ? 1 : 10;
  const index = Math.min(5, Math.max(1, Math.round(level))) - 1;
  return LEVEL_TO_STORED[index];
}

export function storedToLevel(rating: number, kind: ScaleKind): number {
  if (kind === "yesno") return rating >= 5 ? 2 : 1;
  if (rating <= 1) return 1;
  if (rating <= 3) return 2;
  if (rating <= 5) return 3;
  if (rating <= 8) return 4;
  return 5;
}

export function formatStoredRating(
  rating: number | null | undefined,
  symptomId: string,
  customScale?: ScaleKind | null,
): string | null {
  if (rating === null || rating === undefined) return null;
  const kind = getScaleKind(symptomId, customScale);
  const labels = getScaleLabels(symptomId, customScale);
  const level = storedToLevel(rating, kind);
  return labels[level - 1] ?? String(level);
}

export function storedToChartValue(rating: number, symptomId: string, customScale?: ScaleKind | null): number {
  const kind = getScaleKind(symptomId, customScale);
  const level = storedToLevel(rating, kind);
  if (kind === "yesno") return level === 2 ? 5 : 1;
  return level;
}

export function getScaleHint(symptomId: string, customScale?: ScaleKind | null): string {
  const kind = getScaleKind(symptomId, customScale);
  if (kind === "yesno") {
    if (symptomId === "medication-adherence") return "Nein = wie geplant eingenommen · Ja = nicht wie geplant";
    if (symptomId === "menstrual") return "Nein = keine Beschwerden · Ja = Beschwerden";
    return "Nein oder Ja";
  }
  if (kind === "state") {
    const labels = getScaleLabels(symptomId, customScale);
    return `1 = ${labels[0]} · 5 = ${labels[4]}`;
  }
  return "1 = gar nicht · 5 = sehr stark";
}

export function formatChartAverage(
  value: number,
  symptomId: string,
  customScale?: ScaleKind | null,
): string {
  const kind = getScaleKind(symptomId, customScale);
  if (kind === "yesno") {
    if (value < 2.5) return "Nein";
    if (value > 3.5) return "Ja";
    return "teils Ja, teils Nein";
  }
  const labels = getScaleLabels(symptomId, customScale);
  const level = Math.min(5, Math.max(1, Math.round(value)));
  return labels[level - 1] ?? String(level);
}
