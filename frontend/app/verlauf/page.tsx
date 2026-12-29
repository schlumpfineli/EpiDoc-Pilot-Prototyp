"use client";

import { useEffect, useMemo, useState } from "react";
import {
  addDays,
  eachDayOfInterval,
  eachMonthOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  max as maxDate,
  min as minDate,
  parseISO,
  startOfWeek,
  subDays,
  subMonths,
} from "date-fns";
import { de } from "date-fns/locale";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { seizureApi, befindenApi, Befinden, Seizure } from "@/lib/api";
import { useBreakpoint } from "@/lib/hooks/useBreakpoint";
import { toastService } from "@/components/ui";
import { useRoleText } from "@/lib/hooks/useRoleText";
import {
  formatChartAverage,
  getScaleHint,
  getScaleKind,
  storedToChartValue,
  type ScaleKind,
} from "@/lib/befindenScales";

// Vordefinierte Signale aus der Befinden-Seite (Kern + Optional)
const knownSignals = [
  { id: "sleep-rhythm", label: "Schlaf-Wach-Rhythmus" },
  { id: "fatigue", label: "Müdigkeit / Erschöpfung" },
  { id: "concentration", label: "Konzentration" },
  { id: "restlessness", label: "Innere Unruhe" },
  { id: "sensitivity", label: "Reizempfindlichkeit (Licht / Geräusche)" },
  { id: "stress", label: "Stress" },
  { id: "irritability", label: "Reizbarkeit" },
  { id: "medication-adherence", label: "Medikamente weggelassen?" },
  { id: "pain", label: "Schmerzen" },
  { id: "depression", label: "Depressive Belastung" },
  { id: "anxiety", label: "Angst" },
  { id: "headache", label: "Kopfschmerz" },
  { id: "menstrual", label: "Zyklusbezogene Beschwerden" },
  { id: "memory-problems", label: "Gedächtnisprobleme" },
  { id: "confusion", label: "Verwirrtheit" },
  { id: "loss-of-appetite", label: "Appetitlosigkeit" },
  { id: "malaise", label: "Krankheitsgefühl" },
];

const knownSignalMap = new Map(knownSignals.map((s) => [s.id, s.label]));

// Englische Werte (z. B. aus Seed/API) → Deutsch für PDF-Anfallsarten
const seizureTypeLabelDe: Record<string, string> = {
  absence: "Absencen",
  absences: "Absencen",
  myoclonic: "Myoklonische Anfälle",
  focal: "Fokale Anfälle",
  "focal aware": "Fokale Anfälle mit erhaltenem Bewusstsein",
  "focal with preserved awareness": "Fokale Anfälle mit erhaltenem Bewusstsein",
  "focal impaired": "Fokale Anfälle mit beeinträchtigtem Bewusstsein",
  "focal to bilateral": "Fokal-zu-bilateral tonisch-klonische Anfälle",
  "tonic-clonic": "Tonisch-klonische Anfälle",
  generalized: "Generalisierte Anfälle",
  "status epilepticus": "Status epilepticus",
  spasms: "Spasmen",
  unknown: "Anfälle unbekannten Ursprungs",
};

// Englische Werte → Deutsch für PDF-Auslöser
const seizureTriggerLabelDe: Record<string, string> = {
  stress: "Stress",
  "lack of sleep": "Schlafmangel",
  lack_of_sleep: "Schlafmangel",
  "sleep deprivation": "Schlafmangel",
  sleep_deprivation: "Schlafmangel",
  alcohol: "Alkohol",
  drugs: "Drogen",
  "flashing lights": "Flackerndes Licht",
  flashing_lights: "Flackerndes Licht",
  "unknown medication": "Unbekannte Medikamente",
  unknown_medication: "Unbekannte Medikamente",
  dehydration: "Dehydrierung",
  "brain injury": "Gehirnschädigungen",
  brain_injury: "Gehirnschädigungen",
  infection: "Infektion",
};

// Englische Werte → Deutsch für PDF-Nachwirkungen (Symptome nach Anfall)
const seizureAfterEffectLabelDe: Record<string, string> = {
  confusion: "Verwirrtheit",
  tiredness: "Müdigkeit",
  headache: "Kopfschmerzen",
  "muscle ache": "Lähmungserscheinungen",
  muscle_ache: "Lähmungserscheinungen",
  dizziness: "Schwindel",
  nausea: "Übelkeit",
  "speech disorder": "Sprachstörungen",
  speech_disorder: "Sprachstörungen",
  "low mood": "Niedergeschlagenheit",
  low_mood: "Niedergeschlagenheit",
  irritability: "Reizbarkeit",
  "recovery half day": "Erholungszeit: halber Tag",
  "recovery full day": "Erholungszeit: ganzer Tag",
  "recovery more than day": "Erholungszeit: mehr als ein Tag",
};

function toGermanType(value: string): string {
  return seizureTypeLabelDe[value] ?? value;
}
function toGermanTrigger(value: string): string {
  return seizureTriggerLabelDe[value] ?? value;
}
function toGermanAfterEffect(value: string): string {
  return seizureAfterEffectLabelDe[value] ?? value;
}

type TimeRange = "7d" | "30d" | "6m" | "1y";

const COLORS = {
  bg:        '#F8F6F8',
  title:     '#302831',
  subtitle:  '#756B75',
  signal:    '#92A58C',
  seizure:   '#63465E',
  peak:      '#A66B13',
  border:    '#DDDDDD',
  gridLine:  '#DDDDDD',
  activeBg:  '#EDE5EC',
  hoverBg:   '#EDE5EC',
} as const;

const WEEKDAY_LABELS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const CHART_W = 1000;
const CHART_H = 248;
const CHART_PAD = { l: 44, r: 16, t: 18, b: 40 };

function seizureDayKey(date: string): string {
  const match = date.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : format(parseISO(date), "yyyy-MM-dd");
}

function formatRating(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(".", ",");
}

function ratingToY(rating: number): number {
  const plotH = CHART_H - CHART_PAD.t - CHART_PAD.b;
  const clamped = Math.min(5, Math.max(1, rating));
  return CHART_PAD.t + ((5 - clamped) / 4) * plotH;
}

function dayToX(index: number, total: number): number {
  const plotW = CHART_W - CHART_PAD.l - CHART_PAD.r;
  if (total <= 1) return CHART_PAD.l + plotW / 2;
  return CHART_PAD.l + (index / (total - 1)) * plotW;
}

function formatWeekRange(from: Date, to: Date): string {
  const fromKey = format(from, "yyyy-MM-dd");
  const toKey = format(to, "yyyy-MM-dd");
  if (fromKey === toKey) return format(from, "d.M.", { locale: de });
  if (format(from, "yyyy-MM") === format(to, "yyyy-MM")) {
    return `${format(from, "d.")}–${format(to, "d.M.", { locale: de })}`;
  }
  return `${format(from, "d.M.", { locale: de })}–${format(to, "d.M.", { locale: de })}`;
}

export default function VerlaufPage() {
  const { t } = useRoleText();
  const [timeRange, setTimeRange] = useState<TimeRange>("30d");
  const [selectedSignal, setSelectedSignal] = useState<string>("");
  const [seizures, setSeizures] = useState<Seizure[]>([]);
  const [befindenData, setBefindenData] = useState<Befinden[]>([]);
  const [loading, setLoading] = useState(true);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingSeizurePdf, setIsExportingSeizurePdf] = useState(false);
  const breakpoint = useBreakpoint();

  // Eigene Symptom-Labels vom Server laden (geräteübergreifend)
  const [customSymptomMap, setCustomSymptomMap] = useState<Map<string, string>>(new Map());
  const [customScaleMap, setCustomScaleMap] = useState<Map<string, ScaleKind>>(new Map());

  useEffect(() => {
    befindenApi.getCustomLabels()
      .then((res) => {
        const map = new Map<string, string>();
        Object.entries(res.data).forEach(([id, label]) => map.set(id, label));
        setCustomSymptomMap(map);
      })
      .catch(() => { /* Labels nicht verfügbar */ });
    try {
      const stored = localStorage.getItem("customSymptoms");
      if (stored) {
        const parsed = JSON.parse(stored) as Array<{ id?: string; scale?: ScaleKind }>;
        const scaleMap = new Map<string, ScaleKind>();
        parsed.forEach((item) => {
          if (item.id && item.scale) scaleMap.set(item.id, item.scale);
        });
        setCustomScaleMap(scaleMap);
      }
    } catch {
      /* lokale Skalen nicht verfügbar */
    }
  }, []);

  // Setze Zeitraum zurück, wenn auf Mobile ein nicht verfügbarer Zeitraum ausgewählt ist
  useEffect(() => {
    if (breakpoint === "mobile" && (timeRange === "6m" || timeRange === "1y")) {
      setTimeRange("30d");
    }
  }, [breakpoint, timeRange]);

  // Lade Daten
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const [seizuresResponse, befindenResponse] = await Promise.all([
          seizureApi.getAll(),
          befindenApi.getAll({}),
        ]);
        setSeizures(seizuresResponse.data || []);
        setBefindenData(befindenResponse.data || []);
      } catch (error) {
        console.error("Fehler beim Laden der Daten:", error);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, []);

  // Berechne Zeitbereich
  const timeRangeData = useMemo(() => {
    const end = new Date();
    let start: Date;
    switch (timeRange) {
      case "7d":
        start = subDays(end, 6);
        break;
      case "30d":
        start = subDays(end, 29);
        break;
      case "6m":
        start = subMonths(end, 6);
        break;
      case "1y":
        start = subMonths(end, 12);
        break;
    }

    const days = eachDayOfInterval({ start, end });
    return { start, end, days };
  }, [timeRange]);

  // Filtere Anfälle im Zeitbereich
  const seizuresInRange = useMemo(() => {
    return seizures.filter((seizure) => {
      const seizureDate = parseISO(seizure.date);
      return seizureDate >= timeRangeData.start && seizureDate <= timeRangeData.end;
    });
  }, [seizures, timeRangeData]);

  // Finde alle Signale mit mindestens einem Eintrag im gewählten Zeitraum
  const availableSignalsInRange = useMemo(() => {
    const signalsWithData = new Set<string>();
    befindenData.forEach((item) => {
      const itemDate = parseISO(item.date);
      if (
        itemDate >= timeRangeData.start &&
        itemDate <= timeRangeData.end &&
        item.rating !== null &&
        item.rating !== undefined
      ) {
        signalsWithData.add(item.symptom_id);
      }
    });

    const result: Array<{ id: string; label: string }> = [];
    const added = new Set<string>();

    // Vordefinierte Signale mit Daten
    knownSignals.forEach((signal) => {
      if (signalsWithData.has(signal.id)) {
        result.push(signal);
        added.add(signal.id);
      }
    });

    // Eigene Symptome nur anzeigen wenn ein lesbarer Name bekannt ist
    signalsWithData.forEach((id) => {
      if (!added.has(id)) {
        const label = customSymptomMap.get(id);
        if (label) {
          result.push({ id, label });
        }
      }
    });

    return result;
  }, [befindenData, customSymptomMap, timeRangeData]);

  // Setze ausgewähltes Signal zurück, wenn es nicht mehr verfügbar ist
  useEffect(() => {
    if (selectedSignal && !availableSignalsInRange.some((s) => s.id === selectedSignal)) {
      setSelectedSignal("");
    }
  }, [availableSignalsInRange, selectedSignal]);

  // Filtere Befinden-Daten im Zeitbereich und für ausgewähltes Signal
  const signalDataInRange = useMemo(() => {
    if (!selectedSignal) return [];

    return befindenData
      .filter((item) => {
        const itemDate = parseISO(item.date);
        return (
          itemDate >= timeRangeData.start &&
          itemDate <= timeRangeData.end &&
          item.symptom_id === selectedSignal
        );
      })
      .map((item) => ({
        date: item.date,
        rating: item.rating ?? null,
        timeOfDay: item.time_of_day,
      }));
  }, [befindenData, selectedSignal, timeRangeData]);

  // Berechne durchschnittliche Werte pro Tag für das Signal
  const signalByDay = useMemo(() => {
    const dayMap: Record<string, number[]> = {};
    
    signalDataInRange.forEach((item) => {
      const dateStr = format(parseISO(item.date), "yyyy-MM-dd");
      if (item.rating !== null && item.rating !== undefined) {
        if (!dayMap[dateStr]) {
          dayMap[dateStr] = [];
        }
        dayMap[dateStr].push(storedToChartValue(item.rating, selectedSignal, customScaleMap.get(selectedSignal)));
      }
    });

    const result: Record<string, number> = {};
    Object.entries(dayMap).forEach(([date, ratings]) => {
      result[date] = ratings.reduce((sum, r) => sum + r, 0) / ratings.length;
    });

    return result;
  }, [signalDataInRange, selectedSignal, customScaleMap]);

  // Strukturierte Insight-Daten
  type InsightType = "before" | "on" | "none";
  
  interface StructuredInsight {
    type: InsightType;
    text: string;
    strength: "weak" | "moderate" | "strong";
  }

  const MIN_SEIZURES_FOR_INSIGHT = 15;
  const MIN_EFFECT_THRESHOLD = 0.5;

  // Insights: nur bei ≥20 Anfällen und statistisch relevanter Differenz
  const insights = useMemo(() => {
    if (!selectedSignal || seizuresInRange.length === 0) return [];

    const insightsList: StructuredInsight[] = [];
    const signalLabel = availableSignalsInRange.find((s) => s.id === selectedSignal)?.label || knownSignalMap.get(selectedSignal) || customSymptomMap.get(selectedSignal) || selectedSignal;

    if (seizuresInRange.length < MIN_SEIZURES_FOR_INSIGHT) {
      insightsList.push({
        type: "none",
        text: "Für eine aussagekräftige Darstellung werden mindestens 15 dokumentierte Anfälle benötigt. Mit weiteren Einträgen können mögliche Muster klarer erkennbar werden.",
        strength: "weak",
      });
      return insightsList;
    }

    const seizureDates = seizuresInRange.map((s) => parseISO(s.date));
    const daysWithSignal = Object.keys(signalByDay);
    if (daysWithSignal.length === 0) return [];

    const avg = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;

    const collectValues = (dateFn: (seizureDate: Date) => Date[]) => {
      const values: number[] = [];
      seizureDates.forEach((sd) => {
        dateFn(sd).forEach((d) => {
          const k = format(d, "yyyy-MM-dd");
          if (signalByDay[k] !== undefined) values.push(signalByDay[k]);
        });
      });
      return values;
    };

    const daysBeforeValues = collectValues((sd) => [2, 3, 4].map((n) => subDays(sd, n)));
    const daysOnValues = collectValues((sd) => [sd]);
    const daysAfterValues = collectValues((sd) => [1, 2, 3].map((n) => subDays(sd, -n)));

    const allSignalValues = Object.values(signalByDay);
    const avgOverall = allSignalValues.length > 0 ? avg(allSignalValues) : null;
    if (avgOverall === null) return [];

    const checkPattern = (values: number[], type: InsightType) => {
      if (values.length === 0) return;
      const avgVal = avg(values);
      const diff = avgVal - avgOverall;
      if (Math.abs(diff) < MIN_EFFECT_THRESHOLD) return;
      const strength = Math.abs(diff) > 1.0 ? "strong" : Math.abs(diff) > 0.75 ? "moderate" : "weak";
      insightsList.push({
        type,
        text: type === "on"
          ? `In deinen bisherigen Einträgen zeigen sich Unterschiede zwischen Tagen mit und ohne dokumentierte Anfälle. Die Darstellung beschreibt ausschließlich deine selbst erfassten Angaben und erlaubt keine medizinische Bewertung.`
          : `In zeitlicher Nähe zu dokumentierten Anfällen weichen die erfassten Werte teilweise vom Durchschnitt anderer Tage ab. Die Darstellung beschreibt ausschließlich deine selbst erfassten Angaben und erlaubt keine medizinische Bewertung.`,
        strength,
      });
    };

    checkPattern(daysBeforeValues, "before");
    checkPattern(daysOnValues, "on");
    checkPattern(daysAfterValues, "before");

    if (insightsList.length === 0) {
      insightsList.push({
        type: "none",
        text: `Im gewählten Zeitraum zeigen sich bei ${signalLabel} keine auffälligen Unterschiede zwischen Tagen mit und ohne dokumentierte Anfälle.`,
        strength: "weak",
      });
    }

    return insightsList;
  }, [seizuresInRange, selectedSignal, signalByDay, availableSignalsInRange, knownSignalMap, customSymptomMap]);

  const seizureCountByDay = useMemo(() => {
    const counts: Record<string, number> = {};
    seizuresInRange.forEach((seizure) => {
      const key = seizureDayKey(seizure.date);
      counts[key] = (counts[key] ?? 0) + 1;
    });
    return counts;
  }, [seizuresInRange]);

  const seizureDaySet = useMemo(() => new Set(Object.keys(seizureCountByDay)), [seizureCountByDay]);

  const calendarDays = useMemo(() => {
    if (timeRange !== "7d" && timeRange !== "30d") return [];
    const start = timeRangeData.start;
    const end = timeRangeData.end;
    const gridStart = timeRange === "30d" ? startOfWeek(start, { weekStartsOn: 1 }) : start;
    const gridEnd = timeRange === "30d" ? endOfWeek(end, { weekStartsOn: 1 }) : end;
    const startKey = format(start, "yyyy-MM-dd");
    const endKey = format(end, "yyyy-MM-dd");
    return eachDayOfInterval({ start: gridStart, end: gridEnd }).map((day) => {
      const key = format(day, "yyyy-MM-dd");
      const inRange = key >= startKey && key <= endKey;
      return {
        date: day,
        key,
        inRange,
        seizureCount: inRange ? (seizureCountByDay[key] ?? 0) : 0,
      };
    });
  }, [timeRange, timeRangeData, seizureCountByDay]);

  const seizureBars = useMemo(() => {
    if (timeRange === "7d") return [];
    const start = timeRangeData.start;
    const end = timeRangeData.end;

    if (timeRange === "30d") {
      const bars: Array<{ id: string; label: string; count: number }> = [];
      let cursor = startOfWeek(start, { weekStartsOn: 1 });
      while (cursor <= end) {
        const weekEnd = endOfWeek(cursor, { weekStartsOn: 1 });
        const from = maxDate([cursor, start]);
        const to = minDate([weekEnd, end]);
        const count = seizuresInRange.filter((seizure) => {
          const day = parseISO(seizureDayKey(seizure.date));
          return day >= from && day <= to;
        }).length;
        bars.push({
          id: format(from, "yyyy-MM-dd"),
          label: formatWeekRange(from, to),
          count,
        });
        cursor = addDays(weekEnd, 1);
      }
      return bars;
    }

    return eachMonthOfInterval({ start, end }).map((month) => {
      const from = maxDate([month, start]);
      const to = minDate([endOfMonth(month), end]);
      const count = seizuresInRange.filter((seizure) => {
        const day = parseISO(seizureDayKey(seizure.date));
        return day >= from && day <= to;
      }).length;
      return {
        id: format(month, "yyyy-MM"),
        label: format(month, "MMM", { locale: de }),
        count,
      };
    });
  }, [timeRange, timeRangeData, seizuresInRange]);

  const topSeizureTypes = useMemo(() => {
    const typeCount: Record<string, number> = {};
    seizuresInRange.forEach((seizure) => {
      const types = Array.isArray(seizure.type) ? seizure.type : [];
      types.forEach((value) => {
        const label = toGermanType(String(value).trim());
        if (!label) return;
        typeCount[label] = (typeCount[label] ?? 0) + 1;
      });
      if (seizure.custom_type?.trim()) {
        const custom = seizure.custom_type.trim();
        typeCount[custom] = (typeCount[custom] ?? 0) + 1;
      }
    });
    return Object.entries(typeCount).sort((a, b) => b[1] - a[1]).slice(0, 3);
  }, [seizuresInRange]);

  const seizureDatesInRange = useMemo(() => {
    return Object.keys(seizureCountByDay)
      .sort()
      .map((key) => ({
        key,
        label: format(parseISO(key), "d. MMMM", { locale: de }),
        count: seizureCountByDay[key],
      }));
  }, [seizureCountByDay]);

  const comparisonSummary = useMemo(() => {
    if (!selectedSignal) return null;
    const label = availableSignalsInRange.find((s) => s.id === selectedSignal)?.label
      || knownSignalMap.get(selectedSignal)
      || customSymptomMap.get(selectedSignal)
      || selectedSignal;
    const onValues: number[] = [];
    const offValues: number[] = [];
    Object.entries(signalByDay).forEach(([day, value]) => {
      if (seizureDaySet.has(day)) onValues.push(value);
      else offValues.push(value);
    });
    if (onValues.length === 0 && offValues.length === 0) {
      return `Für ${label} gibt es in diesem Zeitraum noch keine Einträge.`;
    }
    const avg = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
    const customScale = customScaleMap.get(selectedSignal);
    const describe = (value: number) => {
      const word = formatChartAverage(value, selectedSignal, customScale);
      if (getScaleKind(selectedSignal, customScale) === "yesno") return word;
      return `${formatRating(value)} (${word})`;
    };
    const yesNo = getScaleKind(selectedSignal, customScale) === "yesno";
    if (onValues.length > 0 && offValues.length > 0) {
      return yesNo
        ? `${label}: an Anfallstagen ${describe(avg(onValues))}, an anderen Tagen ${describe(avg(offValues))}.`
        : `${label} lag an Anfallstagen im Schnitt bei ${describe(avg(onValues))}, an anderen Tagen bei ${describe(avg(offValues))}.`;
    }
    const allValues = [...onValues, ...offValues];
    return yesNo
      ? `${label} war an den erfassten Tagen ${describe(avg(allValues))}.`
      : `${label} lag an den erfassten Tagen im Schnitt bei ${describe(avg(allValues))}.`;
  }, [selectedSignal, availableSignalsInRange, knownSignalMap, customSymptomMap, customScaleMap, signalByDay, seizureDaySet]);

  // Hilfsfunktion: Chart-Daten für ein einzelnes Symptom (für PDF-Export aller Symptome)
  const getChartDataForSignal = (symptomId: string) => {
    const signalData = befindenData
      .filter((item) => {
        const itemDate = parseISO(item.date);
        return (
          itemDate >= timeRangeData.start &&
          itemDate <= timeRangeData.end &&
          item.symptom_id === symptomId
        );
      })
      .map((item) => ({
        date: item.date,
        rating: item.rating ?? null,
      }));
    const dayMap: Record<string, number[]> = {};
    signalData.forEach((item) => {
      const dateStr = format(parseISO(item.date), "yyyy-MM-dd");
      if (item.rating !== null && item.rating !== undefined) {
        if (!dayMap[dateStr]) dayMap[dateStr] = [];
        dayMap[dateStr].push(storedToChartValue(item.rating, symptomId, customScaleMap.get(symptomId)));
      }
    });
    const signalByDay: Record<string, number> = {};
    Object.entries(dayMap).forEach(([date, ratings]) => {
      signalByDay[date] = ratings.reduce((sum, r) => sum + r, 0) / ratings.length;
    });
    const values = Object.values(signalByDay);
    const signalMinMax = values.length === 0 ? { min: 0, max: 10 } : { min: Math.min(...values), max: Math.max(...values) };
    const visData = timeRangeData.days.map((day) => {
      const dayStr = format(day, "yyyy-MM-dd");
      const hasSeizure = seizuresInRange.some((s) => isSameDay(parseISO(s.date), day));
      return { dateStr: dayStr, hasSeizure, signalValue: signalByDay[dayStr] };
    });
    const points = visData
      .map((d, i) => {
        if (d.signalValue === undefined) return null;
        const x = (i / Math.max(visData.length - 1, 1)) * 1000;
        const normalized =
          signalMinMax.max > signalMinMax.min
            ? ((d.signalValue - signalMinMax.min) / (signalMinMax.max - signalMinMax.min)) * 160 + 20
            : 100;
        return { x, y: 200 - normalized, dayIndex: i };
      })
      .filter((p) => p !== null) as Array<{ x: number; y: number; dayIndex: number }>;
    // Punkte in Segmente aufteilen (Lücke >2 Tage = Bruch)
    const segments: Array<Array<{ x: number; y: number }>> = [];
    let seg: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < points.length; i++) {
      if (i > 0 && points[i].dayIndex - points[i - 1].dayIndex > 2) {
        if (seg.length > 0) segments.push(seg);
        seg = [];
      }
      seg.push({ x: points[i].x, y: points[i].y });
    }
    if (seg.length > 0) segments.push(seg);
    return { signalByDay, visualizationData: visData, signalPoints: points, signalMinMax, signalSegments: segments };
  };

  // SVG aus Chart-Daten bauen (Hex-Farben für PDF)
  const buildChartSvg = (
    signalPoints: Array<{ x: number; y: number }>,
    visualizationData: Array<{ dateStr: string; hasSeizure: boolean; signalValue?: number }>,
    segments?: Array<Array<{ x: number; y: number }>>
  ) => {
    const accentHex = "#92A58C";
    const primaryHex = "#302831";
    const polylineSegments = segments && segments.length > 0
      ? segments.filter((s) => s.length > 1).map((s) => s.map((p) => `${p.x},${p.y}`).join(" "))
      : signalPoints.length > 1 ? [signalPoints.map((p) => `${p.x},${p.y}`).join(" ")] : [];
    const seizureLines = visualizationData
      .map((d, i) => {
        if (!d.hasSeizure) return "";
        const x = visualizationData.length > 1 ? (i / (visualizationData.length - 1)) * 1000 : 500;
        return `<line x1="${x}" y1="200" x2="${x}" y2="0" stroke="${primaryHex}" stroke-width="1" stroke-dasharray="4 4" opacity="0.6"/>`;
      })
      .join("");
    const polylineSvg = polylineSegments.map((pts) =>
      `<polyline points="${pts}" fill="none" stroke="${accentHex}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"/>`
    ).join("\n  ");
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200" width="1000" height="200">
  ${polylineSvg}
  ${seizureLines}
</svg>`;
  };

  // Canvas aus SVG-Data-URL erzeugen
  const svgToCanvas = async (svg: string): Promise<HTMLCanvasElement> => {
    const svgDataUrl = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    const img = new Image();
    const canvas = document.createElement("canvas");
    const scale = 2;
    canvas.width = 1000 * scale;
    canvas.height = 200 * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D nicht verfügbar");
    await new Promise<void>((resolve, reject) => {
      img.onload = () => {
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, 1000, 200);
        resolve();
      };
      img.onerror = () => reject(new Error("SVG konnte nicht geladen werden"));
      img.src = svgDataUrl;
    });
    return canvas;
  };

  // PDF-Export: Alle im Zeitraum erfassten Symptome – kompakt, getrennt durch Linie und Weißraum (ab 1 Monat)
  const handleExportPdf = async () => {
    if (timeRange === "7d") {
      toastService.show("PDF-Export ist ab einem Zeitraum von 30 Tagen verfügbar.", "warning");
      return;
    }
    const signalsToExport = availableSignalsInRange;
    if (signalsToExport.length === 0) {
      toastService.show("Keine Symptom-Daten im gewählten Zeitraum.", "warning");
      return;
    }
    setIsExportingPdf(true);
    try {
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF("p", "mm", "a4");
      const pdfW = pdf.internal.pageSize.getWidth();
      const pdfH = pdf.internal.pageSize.getHeight();
      const margin = 12;
      const imgW = pdfW - 2 * margin;
      const chartHeightMm = 48; // kompakte Grafikhöhe
      const lineY = (y: number) => {
        pdf.setDrawColor(200, 200, 200);
        pdf.setLineWidth(0.2);
        pdf.line(margin, y, pdfW - margin, y);
      };

      let y = margin;

      // Titel + Zeitraum (kompakt)
      pdf.setFontSize(14);
      pdf.text("EpiDoc – Analyse", margin, y);
      y += 5;
      pdf.setFontSize(10);
      pdf.text(
        `Zeitraum: ${format(timeRangeData.start, "dd.MM.yyyy", { locale: de })} – ${format(timeRangeData.end, "dd.MM.yyyy", { locale: de })} · ${signalsToExport.length} Symptom${signalsToExport.length === 1 ? "" : "e"}`,
        margin,
        y
      );
      y += 5;
      pdf.setFontSize(9);
      pdf.setTextColor(100, 100, 100);
      pdf.text("Grüne Linie = Symptomverlauf · Gestrichelte Linie = Anfallsereignis", margin, y);
      pdf.setTextColor(0, 0, 0);
      y += 5;
      lineY(y);
      y += 6;

      const spaceAfterChart = 4;
      const spaceAfterLine = 4;
      // Monats-Ticks für PDF-X-Achse aus dem exportierten Zeitraum berechnen (immer, nicht nur 6m/1y)
      const startT = timeRangeData.start.getTime();
      const endT = timeRangeData.end.getTime();
      const pdfMonthTicks: { label: string; position: number }[] = [];
      let d = new Date(timeRangeData.start.getFullYear(), timeRangeData.start.getMonth(), 1);
      while (d.getTime() <= endT) {
        if (d.getTime() >= startT) {
          const position = ((d.getTime() - startT) / (endT - startT)) * 100;
          pdfMonthTicks.push({ label: format(d, "MMM", { locale: de }), position });
        }
        d.setMonth(d.getMonth() + 1);
      }
      const axisH = pdfMonthTicks.length > 0 ? 8 : spaceAfterChart;
      for (let i = 0; i < signalsToExport.length; i++) {
        const signal = signalsToExport[i];
        const labelH = 5;
        const blockH = labelH + 2 + chartHeightMm + axisH + 2 + spaceAfterLine;

        if (y + blockH > pdfH - margin) {
          pdf.addPage();
          y = margin;
        }

        pdf.setFontSize(10);
        pdf.text(signal.label, margin, y);
        y += labelH + 2;

        const { signalPoints: points, visualizationData: visData, signalSegments: segs } = getChartDataForSignal(signal.id);
        const svg = buildChartSvg(points, visData, segs);
        const canvas = await svgToCanvas(svg);
        const imgData = canvas.toDataURL("image/png");
        pdf.addImage(imgData, "PNG", margin, y, imgW, chartHeightMm);
        y += chartHeightMm;

        // X-Achse mit Monaten im PDF (immer wenn der Zeitraum Monatsgrenzen enthält)
        if (pdfMonthTicks.length > 0) {
          const axisY = y + 2;
          pdf.setDrawColor(100, 100, 100);
          pdf.setLineWidth(0.2);
          pdf.line(margin, axisY, margin + imgW, axisY);
          pdfMonthTicks.forEach((t) => {
            const tx = margin + (t.position / 100) * imgW;
            pdf.line(tx, axisY, tx, axisY + 2);
          });
          pdf.setFontSize(8);
          pdf.setTextColor(80, 80, 80);
          pdfMonthTicks.forEach((t) => {
            const tx = margin + (t.position / 100) * imgW;
            const tw = pdf.getTextWidth(t.label);
            pdf.text(t.label, tx - tw / 2, axisY + 5);
          });
          pdf.setTextColor(0, 0, 0);
          pdf.setFontSize(10);
          y += 8;
        } else {
          y += spaceAfterChart;
        }

        if (i < signalsToExport.length - 1) {
          lineY(y);
          y += 2 + spaceAfterLine;
        }
      }

      const filename = `epidoc-analyse-${format(timeRangeData.start, "yyyy-MM-dd")}-bis-${format(timeRangeData.end, "yyyy-MM-dd")}.pdf`;
      pdf.save(filename);
      toastService.show(`${signalsToExport.length} Symptom${signalsToExport.length === 1 ? "" : "e"} als PDF exportiert.`, "success");
    } catch (err) {
      console.error("PDF-Export fehlgeschlagen:", err);
      toastService.show("PDF-Export ist fehlgeschlagen.", "error");
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Hilfsfunktion: Datum-String sicher als dd.MM.yyyy formatieren (API kann YYYY-MM-DD oder ISO-String liefern)
  const formatSeizureDate = (dateStr: string | undefined): string => {
    if (!dateStr || typeof dateStr !== "string") return "";
    const iso = dateStr.slice(0, 10);
    if (iso.length < 10) return dateStr;
    try {
      return format(parseISO(iso), "dd.MM.yyyy", { locale: de });
    } catch {
      return dateStr;
    }
  };

  // PDF-Export: Zusammenfassung der Anfälle (Anzahl pro Monat, genaue Daten, Notfallmedikament, Nachwirkungen)
  const handleExportSeizureSummaryPdf = async () => {
    setIsExportingSeizurePdf(true);
    try {
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF("p", "mm", "a4");
      const pdfW = pdf.internal.pageSize.getWidth();
      const pdfH = pdf.internal.pageSize.getHeight();
      const margin = 12;
      let y = margin;
      const maybeNewPage = () => {
        if (y > pdfH - margin - 25) {
          pdf.addPage();
          y = margin;
        }
      };

      pdf.setFontSize(14);
      pdf.text("EpiDoc – Zusammenfassung Anfälle", margin, y);
      y += 6;
      pdf.setFontSize(10);
      pdf.text(
        `Zeitraum: ${format(timeRangeData.start, "dd.MM.yyyy", { locale: de })} – ${format(timeRangeData.end, "dd.MM.yyyy", { locale: de })}`,
        margin,
        y
      );
      y += 4;
      pdf.setFontSize(8);
      pdf.text("Enthält: genaue Daten, Notfallmedikament, Nachwirkungen", margin, y);
      y += 8;

      // Anfälle pro Monat (chronologisch: alle Monate im Zeitraum)
      const byMonthKey: Record<string, number> = {};
      seizuresInRange.forEach((s) => {
        if (!s.date) return;
        try {
          const key = format(parseISO(String(s.date).slice(0, 10)), "yyyy-MM");
          byMonthKey[key] = (byMonthKey[key] ?? 0) + (s.seizure_count ?? 1);
        } catch {
          // Datum überspringen wenn ungültig
        }
      });
      const monthsInRange: { key: string; label: string }[] = [];
      let d = new Date(timeRangeData.start.getFullYear(), timeRangeData.start.getMonth(), 1);
      const endT = timeRangeData.end.getTime();
      while (d.getTime() <= endT) {
        monthsInRange.push({
          key: format(d, "yyyy-MM"),
          label: format(d, "MMMM yyyy", { locale: de }),
        });
        d.setMonth(d.getMonth() + 1);
      }

      maybeNewPage();
      pdf.setFontSize(11);
      pdf.text("Anfälle pro Monat", margin, y);
      y += 5;
      pdf.setFontSize(9);
      if (monthsInRange.length === 0) {
        pdf.text("Keine Anfälle im gewählten Zeitraum.", margin, y);
        y += 6;
      } else {
        monthsInRange.forEach(({ key, label }) => {
          const count = byMonthKey[key] ?? 0;
          pdf.text(`${label}: ${count}`, margin, y);
          y += 5;
        });
        y += 3;
      }

      // Anfälle mit genauen Daten (Datum dd.MM.yyyy, Anzahl)
      const byDateKey: Record<string, number> = {};
      seizuresInRange.forEach((s) => {
        const key = typeof s.date === "string" ? s.date.slice(0, 10) : "";
        if (!key) return;
        byDateKey[key] = (byDateKey[key] ?? 0) + (s.seizure_count ?? 1);
      });
      const sortedDates = Object.keys(byDateKey).sort();
      maybeNewPage();
      pdf.setFontSize(11);
      pdf.text("Anfälle mit genauen Daten", margin, y);
      y += 5;
      pdf.setFontSize(9);
      if (sortedDates.length === 0) {
        pdf.text("Keine Anfälle im gewählten Zeitraum.", margin, y);
        y += 6;
      } else {
        sortedDates.forEach((dateStr) => {
          const count = byDateKey[dateStr];
          const label = formatSeizureDate(dateStr);
          if (!label) return;
          pdf.text(`• ${label}: ${count} Anfall${count !== 1 ? "fälle" : ""}`, margin, y);
          y += 5;
        });
        y += 3;
      }

      // Notfallmedikament eingenommen an (Datum + Medikamentenname) – API kann true, 1 oder "1" liefern
      const emergencyEntries = seizuresInRange.filter((s) => Boolean(s.emergency_med) === true);
      maybeNewPage();
      pdf.setFontSize(11);
      pdf.text("Notfallmedikament eingenommen an", margin, y);
      y += 5;
      pdf.setFontSize(9);
      if (emergencyEntries.length === 0) {
        pdf.text("Keine Einnahme im gewählten Zeitraum.", margin, y);
        y += 6;
      } else {
        emergencyEntries.forEach((s) => {
          const dateLabel = formatSeizureDate(s.date);
          if (!dateLabel) return;
          const med = s.emergency_med_name?.trim();
          pdf.text(`• ${dateLabel}${med ? ` (${med})` : ""}`, margin, y);
          y += 5;
        });
        y += 3;
      }

      // Häufigste Anfallsarten (type[] + custom_type) – Ausgabe auf Deutsch
      const typeCount: Record<string, number> = {};
      seizuresInRange.forEach((s) => {
        const types = Array.isArray(s.type) ? s.type : s.type != null && s.type !== "" ? [String(s.type)] : [];
        types.forEach((t) => {
          const label = toGermanType(String(t).trim());
          typeCount[label] = (typeCount[label] ?? 0) + (s.seizure_count ?? 1);
        });
        if (s.custom_type?.trim()) {
          const c = s.custom_type.trim();
          typeCount[c] = (typeCount[c] ?? 0) + (s.seizure_count ?? 1);
        }
      });
      const topTypes = Object.entries(typeCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
      maybeNewPage();
      pdf.setFontSize(11);
      pdf.text("Häufigste Anfallsarten", margin, y);
      y += 5;
      pdf.setFontSize(9);
      if (topTypes.length === 0) {
        pdf.text("Keine Angaben.", margin, y);
        y += 6;
      } else {
        topTypes.forEach(([name, count]) => {
          pdf.text(`• ${name}: ${count}`, margin, y);
          y += 5;
        });
        y += 3;
      }

      // Häufigste Auslöser (triggers[] + custom_triggers) – Ausgabe auf Deutsch
      const triggerCount: Record<string, number> = {};
      seizuresInRange.forEach((s) => {
        const triggers = Array.isArray(s.triggers) ? s.triggers : s.triggers != null && s.triggers !== "" ? [String(s.triggers)] : [];
        triggers.forEach((t) => {
          const label = toGermanTrigger(String(t).trim());
          triggerCount[label] = (triggerCount[label] ?? 0) + (s.seizure_count ?? 1);
        });
        if (s.custom_triggers?.trim()) {
          const c = s.custom_triggers.trim();
          triggerCount[c] = (triggerCount[c] ?? 0) + (s.seizure_count ?? 1);
        }
      });
      const topTriggers = Object.entries(triggerCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
      maybeNewPage();
      pdf.setFontSize(11);
      pdf.text("Häufigste Auslöser", margin, y);
      y += 5;
      pdf.setFontSize(9);
      if (topTriggers.length === 0) {
        pdf.text("Keine Angaben.", margin, y);
        y += 6;
      } else {
        topTriggers.forEach(([name, count]) => {
          pdf.text(`• ${name}: ${count}`, margin, y);
          y += 5;
        });
        y += 3;
      }

      // Häufigste Nachwirkungen (Symptome nach Anfall: after_effects[] + custom_after_effects)
      const afterEffectCount: Record<string, number> = {};
      seizuresInRange.forEach((s) => {
        const effects = Array.isArray(s.after_effects) ? s.after_effects : s.after_effects != null && s.after_effects !== "" ? [String(s.after_effects)] : [];
        effects.forEach((e) => {
          const label = toGermanAfterEffect(String(e).trim());
          afterEffectCount[label] = (afterEffectCount[label] ?? 0) + (s.seizure_count ?? 1);
        });
        if (s.custom_after_effects?.trim()) {
          const c = s.custom_after_effects.trim();
          afterEffectCount[c] = (afterEffectCount[c] ?? 0) + (s.seizure_count ?? 1);
        }
      });
      const topAfterEffects = Object.entries(afterEffectCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
      maybeNewPage();
      pdf.setFontSize(11);
      pdf.text("Häufigste Nachwirkungen (Symptome nach Anfall)", margin, y);
      y += 5;
      pdf.setFontSize(9);
      if (topAfterEffects.length === 0) {
        pdf.text("Keine Angaben.", margin, y);
        y += 6;
      } else {
        topAfterEffects.forEach(([name, count]) => {
          pdf.text(`• ${name}: ${count}`, margin, y);
          y += 5;
        });
      }

      const filename = `epidoc-anfaelle-${format(timeRangeData.start, "yyyy-MM-dd")}-bis-${format(timeRangeData.end, "yyyy-MM-dd")}.pdf`;
      pdf.save(filename);
      toastService.show("Anfälle-Zusammenfassung als PDF exportiert.", "success");
    } catch (err) {
      console.error("PDF-Export Anfälle fehlgeschlagen:", err);
      toastService.show("PDF-Export ist fehlgeschlagen.", "error");
    } finally {
      setIsExportingSeizurePdf(false);
    }
  };

  if (loading) {
    return (
      <ProtectedRoute>
        <div className="min-h-screen flex items-center justify-center" style={{ background: "#F8F6F8" }}>
          <p className="text-body text-foreground-400">Einen Moment…</p>
        </div>
      </ProtectedRoute>
    );
  }

  const isMobile = breakpoint === "mobile";
  const selectedSignalLabel = availableSignalsInRange.find((s) => s.id === selectedSignal)?.label;
  const selectedScaleKind = selectedSignal
    ? getScaleKind(selectedSignal, customScaleMap.get(selectedSignal))
    : "complaint";
  const chartTicks = selectedScaleKind === "yesno" ? [1, 5] : [1, 3, 5];
  const seizureDayCount = seizureDaySet.size;
  const emergencyMedCount = seizuresInRange.filter((seizure) => Boolean(seizure.emergency_med)).length;
  const maxBarCount = Math.max(1, ...seizureBars.map((bar) => bar.count));
  const chartDays = timeRangeData.days;
  const chartPoints = chartDays
    .map((day, index) => {
      const key = format(day, "yyyy-MM-dd");
      const value = signalByDay[key];
      if (value === undefined) return null;
      return { key, index, value, x: dayToX(index, chartDays.length), y: ratingToY(value) };
    })
    .filter((point): point is { key: string; index: number; value: number; x: number; y: number } => point !== null);
  const chartSegments: Array<typeof chartPoints> = [];
  chartPoints.forEach((point) => {
    const current = chartSegments[chartSegments.length - 1];
    if (!current || point.index - current[current.length - 1].index > 1) {
      chartSegments.push([point]);
    } else {
      current.push(point);
    }
  });
  const xTickIndexes = (() => {
    if (chartDays.length <= 7) return chartDays.map((_, index) => index);
    if (timeRange === "30d") {
      const ticks = [0];
      for (let i = 7; i < chartDays.length - 1; i += 7) ticks.push(i);
      ticks.push(chartDays.length - 1);
      return ticks;
    }
    const ticks: number[] = [];
    chartDays.forEach((day, index) => {
      if (day.getDate() === 1) ticks.push(index);
    });
    if (ticks.length === 0 || ticks[0] > 12) ticks.unshift(0);
    if (ticks.length > 1 && ticks[1] - ticks[0] < 14) ticks.shift();
    const spaced = timeRange === "1y" ? ticks.filter((_, index) => index % 2 === 0) : ticks;
    if (spaced[0] !== 0) spaced.unshift(0);
    return spaced;
  })();
  const insightFootnote = selectedSignal && seizuresInRange.length < MIN_SEIZURES_FOR_INSIGHT
    ? insights[0]?.text ?? null
    : null;

  return (
    <ProtectedRoute>
      <div className="min-h-screen pb-20 xl:pb-0" style={{ background: "#F8F6F8" }}>
        <div className="px-4 pt-10 pb-8 sm:px-6 lg:px-8 mb-2">
          <div className="mx-auto max-w-4xl">
            <h1 className="mb-1 text-center text-h4 sm:text-h3 font-medium" style={{ color: "#302831" }}>
              {t("Was zeigen deine Einträge?")}
            </h1>
            <p className="text-center text-[13px]" style={{ color: "#756B75" }}>
              {t("Muster in deinen selbst erfassten Daten — übersichtlich dargestellt.")}
            </p>
          </div>
        </div>

        <div className="mx-auto max-w-4xl px-4 pt-4 pb-6 sm:px-6 lg:px-8">
          <div className="mb-6">
            <div className="flex w-fit flex-wrap rounded-full bg-[#EDE5EC] p-[3px]">
              {[
                { id: "7d" as TimeRange, label: "7 Tage" },
                { id: "30d" as TimeRange, label: "30 Tage" },
                ...(isMobile ? [] : [
                  { id: "6m" as TimeRange, label: "6 Monate" },
                  { id: "1y" as TimeRange, label: "1 Jahr" },
                ]),
              ].map((range) => {
                const isActive = timeRange === range.id;
                return (
                  <button
                    key={range.id}
                    type="button"
                    onClick={() => setTimeRange(range.id)}
                    className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                      isActive
                        ? "bg-[#63465E] text-white"
                        : "bg-transparent text-[#756B75] hover:text-[#302831]"
                    }`}
                  >
                    {range.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mb-6 grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-white px-3 py-4 text-center">
              <p className="text-[20px] font-semibold text-[#63465E]">{seizuresInRange.length}</p>
              <p className="mt-1 text-[12px] text-[#756B75]">{seizuresInRange.length === 1 ? "Anfall" : "Anfälle"}</p>
            </div>
            <div className="rounded-2xl bg-white px-3 py-4 text-center">
              <p className="text-[20px] font-semibold text-[#302831]">{seizureDayCount}</p>
              <p className="mt-1 text-[12px] text-[#756B75]">{seizureDayCount === 1 ? "Tag" : "Tage"} mit Anfällen</p>
            </div>
            <div className="rounded-2xl bg-white px-3 py-4 text-center">
              <p className="text-[20px] font-semibold text-[#A66B13]">{emergencyMedCount}</p>
              <p className="mt-1 text-[12px] text-[#756B75]">Notfallmedikamente</p>
            </div>
          </div>

          <section className="mb-8 rounded-[20px] bg-white p-5 shadow-[0_6px_20px_rgba(48,40,49,0.05)]" data-testid="analysis-seizure-overview">
            <h2 className="mb-4 text-[15px] font-medium text-[#302831]">{t("Wann gab es Anfälle?")}</h2>

            {seizuresInRange.length === 0 ? (
              <p className="text-[13px] text-[#756B75]">In diesem Zeitraum sind keine Anfälle eingetragen.</p>
            ) : (
              <>
                {(timeRange === "7d" || timeRange === "30d") && (
                  <div className="mb-5">
                    {timeRange === "30d" && (
                      <div className="mb-2 grid grid-cols-7 gap-1">
                        {WEEKDAY_LABELS.map((label) => (
                          <div key={label} className="text-center text-[10px] text-[#756B75]">{label}</div>
                        ))}
                      </div>
                    )}
                    <div className={`grid gap-1 ${timeRange === "7d" ? "grid-cols-7" : "grid-cols-7"}`}>
                      {calendarDays.map((day) => (
                        <div
                          key={day.key}
                          className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl px-1 py-1.5 ${
                            !day.inRange
                              ? "opacity-0"
                              : day.seizureCount > 0
                                ? "bg-[#EDE5EC]"
                                : "bg-[#F8F6F8]"
                          }`}
                        >
                          {day.inRange && (
                            <>
                              {timeRange === "7d" && (
                                <span className="text-[10px] text-[#756B75]">
                                  {format(day.date, "EEEEE", { locale: de })}
                                </span>
                              )}
                              <span className={`text-[12px] ${day.seizureCount > 0 ? "font-semibold text-[#63465E]" : "text-[#302831]"}`}>
                                {format(day.date, "d")}
                              </span>
                              {day.seizureCount > 0 && (
                                <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-[#63465E]" aria-hidden />
                              )}
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-[11px] text-[#756B75]">Markierte Tage hatten einen Anfall.</p>
                  </div>
                )}

                {seizureBars.length > 0 && (
                  <div className="mb-5">
                    <p className="mb-3 text-[12px] text-[#756B75]">
                      {timeRange === "30d" ? "Anfälle pro Woche" : "Anfälle pro Monat"}
                    </p>
                    <div className="flex h-32 items-end gap-2">
                      {seizureBars.map((bar) => (
                        <div key={bar.id} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                          <span className="text-[11px] font-medium text-[#63465E]">{bar.count}</span>
                          <div className="flex h-20 w-full items-end rounded-md bg-[#F8F6F8]">
                            <div
                              className="w-full rounded-md bg-[#63465E]"
                              style={{ height: `${Math.max(bar.count > 0 ? 12 : 0, (bar.count / maxBarCount) * 100)}%` }}
                            />
                          </div>
                          <span className="text-center text-[10px] leading-tight text-[#756B75]" title={bar.label}>
                            {bar.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(timeRange === "6m" || timeRange === "1y") && seizureDatesInRange.length > 0 && (
                  <div className="mb-5">
                    <p className="mb-2 text-[12px] text-[#756B75]">Anfallstage</p>
                    <div className="flex flex-wrap gap-1.5">
                      {seizureDatesInRange.map((day) => (
                        <span key={day.key} className="rounded-full bg-[#EDE5EC] px-2.5 py-1 text-[12px] text-[#63465E]">
                          {day.label}{day.count > 1 ? ` · ${day.count}` : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {topSeizureTypes.length > 0 && (
                  <div>
                    <p className="mb-2 text-[12px] text-[#756B75]">Häufigste Anfallsarten</p>
                    <div className="space-y-2">
                      {topSeizureTypes.map(([label, count]) => (
                        <div key={label} className="flex items-center justify-between gap-3 text-[13px]">
                          <span className="text-[#302831]">{label}</span>
                          <span className="text-[#756B75]">{count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="mb-8" data-testid="analysis-compare">
            <h2 className="mb-3 text-[15px] font-medium text-[#302831]">{t("Mit Befinden vergleichen")}</h2>
            {availableSignalsInRange.length === 0 ? (
              <p className="text-[13px] text-[#756B75]">In diesem Zeitraum gibt es noch keine Befinden-Einträge zum Vergleichen.</p>
            ) : (
              <div className="mb-4 flex flex-wrap gap-2">
                {availableSignalsInRange.map((signal) => {
                  const isActive = selectedSignal === signal.id;
                  return (
                    <button
                      key={signal.id}
                      type="button"
                      onClick={() => setSelectedSignal(isActive ? "" : signal.id)}
                      className={`rounded-full px-3 py-1.5 text-[13px] transition ${
                        isActive
                          ? "bg-[#63465E] text-white"
                          : "bg-white text-[#302831] hover:bg-[#EDE5EC]"
                      }`}
                    >
                      {signal.label}
                    </button>
                  );
                })}
              </div>
            )}

            {!selectedSignal && availableSignalsInRange.length > 0 && (
              <p className="text-[13px] text-[#756B75]">
                {t("Tippe auf ein Befinden, um es mit den Anfällen zu vergleichen.")}
              </p>
            )}

            {selectedSignal && availableSignalsInRange.some((signal) => signal.id === selectedSignal) && (
              <div className="rounded-[20px] bg-white p-5 shadow-[0_6px_20px_rgba(48,40,49,0.05)]">
                <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#756B75]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-[2px] w-4 rounded-full bg-[#92A58C]" />
                    {selectedSignalLabel}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#63465E]" />
                    Anfallstag
                  </span>
                  <span>{selectedSignal ? getScaleHint(selectedSignal, customScaleMap.get(selectedSignal)) : "Skala 1–5"}</span>
                </div>

                {chartPoints.length === 0 ? (
                  <p className="py-10 text-center text-[13px] text-[#756B75]">
                    Für dieses Befinden gibt es in diesem Zeitraum noch keine Werte.
                  </p>
                ) : (
                  <div className={isMobile ? "overflow-x-auto" : undefined}>
                    <svg
                      className={`h-56 w-full ${isMobile ? "min-w-[560px]" : ""}`}
                      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                      role="img"
                      aria-label={`${selectedSignalLabel} im Vergleich mit Anfallstagen`}
                    >
                      {chartTicks.map((tick) => {
                        const y = ratingToY(tick);
                        const tickLabel = selectedScaleKind === "yesno" ? (tick === 5 ? "Ja" : "Nein") : String(tick);
                        return (
                          <g key={tick}>
                            <line
                              x1={CHART_PAD.l}
                              x2={CHART_W - CHART_PAD.r}
                              y1={y}
                              y2={y}
                              stroke="#EDE5EC"
                              strokeWidth="1"
                            />
                            <text x={CHART_PAD.l - 8} y={y + 4} textAnchor="end" fill="#756B75" fontSize="12">
                              {tickLabel}
                            </text>
                          </g>
                        );
                      })}
                      {chartDays.map((day, index) => {
                        const key = format(day, "yyyy-MM-dd");
                        if (!seizureDaySet.has(key)) return null;
                        const x = dayToX(index, chartDays.length);
                        return (
                          <g key={`seizure-${key}`}>
                            <line
                              x1={x}
                              x2={x}
                              y1={CHART_PAD.t}
                              y2={CHART_H - CHART_PAD.b}
                              stroke="#63465E"
                              strokeWidth="1.5"
                              strokeDasharray="4 4"
                              opacity="0.35"
                            />
                            <circle cx={x} cy={CHART_H - CHART_PAD.b + 10} r="4" fill="#63465E" />
                          </g>
                        );
                      })}
                      {chartSegments.map((segment, segmentIndex) => (
                        segment.length > 1 ? (
                          <polyline
                            key={`line-${segmentIndex}`}
                            fill="none"
                            stroke="#92A58C"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            points={segment.map((point) => `${point.x},${point.y}`).join(" ")}
                          />
                        ) : null
                      ))}
                      {chartPoints.map((point) => (
                        <circle key={point.key} cx={point.x} cy={point.y} r="4.5" fill="#92A58C" />
                      ))}
                      {xTickIndexes.map((index) => {
                        const day = chartDays[index];
                        const x = dayToX(index, chartDays.length);
                        const label = timeRange === "6m" || timeRange === "1y"
                          ? format(day, "MMM", { locale: de })
                          : format(day, "d.M.", { locale: de });
                        return (
                          <text key={`tick-${index}`} x={x} y={CHART_H - 8} textAnchor="middle" fill="#756B75" fontSize="11">
                            {label}
                          </text>
                        );
                      })}
                    </svg>
                  </div>
                )}

                {comparisonSummary && (
                  <p className="mt-4 text-[13px] leading-relaxed text-[#302831]">{comparisonSummary}</p>
                )}
                {insightFootnote && seizuresInRange.length < MIN_SEIZURES_FOR_INSIGHT && (
                  <p className="mt-2 text-[11px] leading-relaxed text-[#756B75]">{insightFootnote}</p>
                )}
                <p className="mt-2 text-[11px] text-[#756B75]">
                  {t("Die Darstellung beschreibt ausschließlich deine selbst erfassten Angaben.")}
                </p>
              </div>
            )}
          </section>

          <section className="rounded-[20px] bg-white p-5 shadow-[0_6px_20px_rgba(48,40,49,0.05)]">
            <h2 className="mb-1 text-[15px] font-medium text-[#302831]">Für den Arztbesuch</h2>
            <p className="mb-4 text-[12px] text-[#756B75]">Die Übersicht als PDF mitnehmen.</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportSeizureSummaryPdf}
                disabled={isExportingSeizurePdf}
                className="rounded-full bg-[#63465E] px-4 py-2 text-[13px] font-medium text-white transition hover:bg-[#51394D] disabled:opacity-50"
              >
                {isExportingSeizurePdf ? "Exportiere…" : "Anfallsübersicht"}
              </button>
              {availableSignalsInRange.length > 0 && timeRange !== "7d" && (
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={isExportingPdf}
                  className="rounded-full border border-[#DDDDDD] bg-white px-4 py-2 text-[13px] font-medium text-[#302831] transition hover:bg-[#EDE5EC] disabled:opacity-50"
                >
                  {isExportingPdf ? "Exportiere…" : "Befinden-Verläufe"}
                </button>
              )}
              {availableSignalsInRange.length > 0 && timeRange === "7d" && (
                <span className="text-[12px] text-[#756B75]">Befinden-Verläufe gibt es ab 30 Tagen.</span>
              )}
            </div>
          </section>
        </div>

        <div className="mx-auto max-w-4xl px-4 pt-6 pb-10 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 text-[11px]">
            <svg className="h-3.5 w-3.5 flex-shrink-0 text-[#63465E]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            <span className="text-[#4E6A60]">Deine Daten werden verschlüsselt verarbeitet und nicht zu Werbezwecken weitergegeben.</span>
          </div>
        </div>
      </div>
    </ProtectedRoute>
  );
}
