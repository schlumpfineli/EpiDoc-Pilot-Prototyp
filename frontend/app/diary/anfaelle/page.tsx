"use client";

import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  format,
  isToday,
  addMonths,
  subMonths,
  getDay,
  parseISO,
} from "date-fns";
import { de } from "date-fns/locale";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { DiarySwitcher } from "@/components/DiarySwitcher";
import {
  seizureApi,
  seizureOptionApi,
  journalApi,
  SeizureCustomOption,
  SeizureCustomOptionKind,
  SeizureCustomOptions,
} from "@/lib/api";
import { toastService } from "@/components/ui";
import { useRoleText } from "@/lib/hooks/useRoleText";
import { FORM_REVISION } from "@/lib/form-revision";

type DiaryEntry = {
  hasSeizure: boolean;
  hasEmergencyMed: boolean;
  seizureCount: number;
  emergencyCount: number;
  seizures: SeizureFormData[]; // Array von Anfall-Daten für mehrere Anfälle pro Tag
};

type SeizureFormData = {
  id?: number; // Backend-ID für Updates
  type: string[];
  customType: string;
  multipleSeizures: string; // "nein" | "ja" | ""
  time: string; // Uhrzeit im Format HH:mm (für einzelne Anfälle)
  timeFrom: string; // Zeitraum von (für mehrere Anfälle)
  timeTo: string; // Zeitraum bis (für mehrere Anfälle)
  feltBefore: string;
  feltSymptoms: string;
  seizureCount: string;
  durationMinutes: string;
  durationSeconds: string;
  afterEffects: string[];
  customAfterEffects: string;
  triggers: string[];
  customTriggers: string;
  emergencyMed: string;
  emergencyMedName: string;
  emergencyMedDose: string;
  video: File | null;
};

function calendarDateFromApi(value: string): string {
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : format(parseISO(value), "yyyy-MM-dd");
}

function clockTimeFromApi(value?: string | null): string {
  if (!value) return "";
  const match = value.match(/^(\d{2}):(\d{2})/);
  return match ? `${match[1]}:${match[2]}` : "";
}

const seizureTypes = [
  "Absencen",
  "Myoklonische Anfälle",
  "Fokale Anfälle",
  "Fokale Anfälle mit erhaltenem Bewusstsein",
  "Fokale Anfälle mit beeinträchtigtem Bewusstsein",
  "Fokal-zu-bilateral tonisch-klonische Anfälle",
  "Tonisch-klonische Anfälle",
  "Status epilepticus",
  "Spasmen",
  "Anfälle unbekannten Ursprungs",
];

const afterEffectsOptions = [
  "Erholungszeit: halber Tag",
  "Erholungszeit: ganzer Tag",
  "Erholungszeit: mehr als ein Tag",
  "Kopfschmerzen",
  "Schwindel",
  "Übelkeit",
  "Verwirrtheit",
  "Sprachstörungen",
  "Niedergeschlagenheit",
  "Lähmungserscheinungen",
  "Müdigkeit",
  "Reizbarkeit",
];

const triggerOptions = [
  "Schlafmangel",
  "Stress",
  "Alkohol",
  "Drogen",
  "Flackerndes Licht",
  "Unbekannte Medikamente",
  "Dehydrierung",
  "Gehirnschädigungen",
  "Infektion",
];

const RETIRED_TRIGGER_LABELS: Record<string, string> = {
  "zu wenig schlaf wegen nachtdienst": "Schlafmangel",
  "streit mit chef": "",
};

function remapTriggerLabel(label: string): string {
  return RETIRED_TRIGGER_LABELS[label.trim().toLowerCase()] ?? label;
}

function remapTriggerLabels(labels: string[]): string[] {
  const seen = new Set<string>();
  const mapped: string[] = [];
  for (const label of labels) {
    const next = remapTriggerLabel(label);
    if (!next || seen.has(next)) continue;
    seen.add(next);
    mapped.push(next);
  }
  return mapped;
}

// Selbst eingetragene Auffälligkeiten/Auslöser liegen im Backend, lokal nur als Offline-Cache
const CUSTOM_OPTIONS_CACHE_KEY = "diary-custom-options";

const EMPTY_CUSTOM_OPTIONS: SeizureCustomOptions = { after_effects: [], triggers: [] };

function sanitizeCustomOptions(value: unknown): SeizureCustomOption[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is SeizureCustomOption =>
      typeof entry === "object" &&
      entry !== null &&
      typeof (entry as SeizureCustomOption).id === "number" &&
      typeof (entry as SeizureCustomOption).label === "string" &&
      !((entry as SeizureCustomOption).label.trim().toLowerCase() in RETIRED_TRIGGER_LABELS)
  );
}

function loadCachedCustomOptions(): SeizureCustomOptions {
  if (typeof window === "undefined") return EMPTY_CUSTOM_OPTIONS;
  try {
    const parsed = JSON.parse(localStorage.getItem(CUSTOM_OPTIONS_CACHE_KEY) || "null");
    if (typeof parsed !== "object" || parsed === null) return EMPTY_CUSTOM_OPTIONS;
    return {
      after_effects: sanitizeCustomOptions((parsed as SeizureCustomOptions).after_effects),
      triggers: sanitizeCustomOptions((parsed as SeizureCustomOptions).triggers),
    };
  } catch {
    return EMPTY_CUSTOM_OPTIONS;
  }
}

function cacheCustomOptions(options: SeizureCustomOptions) {
  try {
    localStorage.setItem(CUSTOM_OPTIONS_CACHE_KEY, JSON.stringify(options));
  } catch {
    // Speicher nicht verfügbar (z. B. privater Modus) – Liste kommt beim nächsten Laden vom Server
  }
}

/** Alte lokale Listen aus der Zeit vor der Backend-Speicherung */
function loadLegacyCustomLabels(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === "string" && value.trim() !== "");
  } catch {
    return [];
  }
}

/** Freitextfeld in einzelne Einträge zerlegen – Komma trennt mehrere Angaben */
function splitCustomEntries(raw: string): string[] {
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value !== "" && value.length <= 255);
}

/** Nur noch unbekannte Angaben zurückgeben – Duplikate (auch bei anderer Schreibweise) überspringen */
function newCustomLabels(
  raw: string,
  existing: SeizureCustomOption[],
  builtIn: readonly string[]
): string[] {
  const known = new Set(
    [...existing.map((option) => option.label), ...builtIn, ...Object.values(RETIRED_TRIGGER_LABELS)]
      .map((label) => label.toLowerCase())
  );
  const fresh: string[] = [];

  for (const label of splitCustomEntries(raw)) {
    const mapped = remapTriggerLabel(label);
    if (!mapped) continue;
    const key = mapped.toLowerCase();
    if (known.has(key) || key in RETIRED_TRIGGER_LABELS) continue;
    known.add(key);
    fresh.push(mapped);
  }

  return fresh;
}

// Optionen für Zeitauswahl (Stunde 00–23, Minute alle 5 Min: 00, 05, 10, … 55)
const hourOptions = Array.from({ length: 24 }, (_, i) =>
  String(i).padStart(2, "0")
);
const minuteOptions = Array.from({ length: 12 }, (_, i) =>
  String(i * 5).padStart(2, "0")
);

/** Minute (00–59) auf nächsten 5-Minuten-Schritt runden für Anzeige */
function roundMinuteToFive(min: string): string {
  const num = parseInt(min, 10) || 0;
  const rounded = Math.round(num / 5) * 5;
  const clamped = Math.min(55, Math.max(0, rounded));
  return String(clamped).padStart(2, "0");
}

const SCROLL_ITEM_HEIGHT = 2.25; // rem, feste Höhe pro Eintrag für Scroll-Berechnung
const VISIBLE_TIME_OPTIONS = 5;

/** Scroll-Dropdown: mindestens 4 Zahlen sichtbar, Rest beim Scrollen. */
function ScrollTimeSelect({
  options,
  value,
  onChange,
  "aria-label": ariaLabel,
  className = "",
}: {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  "aria-label": string;
  className?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [centerIndex, setCenterIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selectedIndex = options.indexOf(value);

  // Klick außerhalb schließt
  useEffect(() => {
    if (!isOpen) return;
    const handle = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [isOpen]);

  // Beim Öffnen: gewählten Eintrag zentrieren und centerIndex setzen
  useEffect(() => {
    if (!isOpen || selectedIndex < 0 || !listRef.current) return;
    setCenterIndex(selectedIndex);
    const el = listRef.current.children[selectedIndex] as HTMLElement;
    if (el) el.scrollIntoView({ block: "center", behavior: "auto" });
  }, [isOpen, selectedIndex]);

  // Beim Scrollen: mittlere sichtbare Zeile ermitteln (für Opacity)
  const handleScroll = () => {
    const list = listRef.current;
    if (!list || options.length === 0) return;
    const scrollTop = list.scrollTop;
    const height = list.clientHeight;
    const itemHeightRem = SCROLL_ITEM_HEIGHT;
    const itemHeightPx = itemHeightRem * 16;
    const centerY = scrollTop + height / 2;
    const index = Math.min(
      options.length - 1,
      Math.max(0, Math.round((centerY - itemHeightPx / 2) / itemHeightPx))
    );
    setCenterIndex(index);
  };

  return (
    <div ref={containerRef} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        onClick={() => setIsOpen((o) => !o)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`w-full rounded-full border border-[#DDDDDD] bg-white px-3 py-1.5 text-[13px] text-[#756B75] text-left focus:border-[#63465E] focus:outline-none focus:ring-1 focus:ring-[#63465E]/20 cursor-pointer flex items-center justify-between ${isOpen ? "border-[#63465E] ring-1 ring-[#63465E]/20 text-[#302831]" : ""}`}
      >
        <span>{value}</span>
        <svg className={`h-3.5 w-3.5 text-[#756B75] shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {isOpen && (
        <ul
          ref={listRef}
          role="listbox"
          aria-label={ariaLabel}
          onScroll={handleScroll}
          className="relative z-20 mt-1 overflow-y-auto rounded-lg border border-background-200 bg-white shadow-lg [scrollbar-width:thin]"
          style={{ height: `${VISIBLE_TIME_OPTIONS * SCROLL_ITEM_HEIGHT}rem` }}
        >
          {options.map((opt, i) => {
            const distanceFromCenter = Math.abs(i - centerIndex);
            const opacity =
              distanceFromCenter === 0 ? 1 : distanceFromCenter === 1 ? 0.82 : distanceFromCenter === 2 ? 0.62 : 0.42;
            return (
              <li
                key={opt}
                role="option"
                aria-selected={opt === value}
                className="h-9 flex items-center"
                style={{ opacity }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt);
                    setIsOpen(false);
                  }}
                  className={`w-full h-full px-3 text-[13px] text-left hover:bg-primary-50 focus:bg-primary-50 focus:outline-none transition-opacity ${opt === value ? "bg-primary-100 font-medium text-primary-800" : "text-[#756B75]"}`}
                >
                  {opt}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FormSection({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-[var(--spacing-m)]">
      {title ? (
        <h3 className="text-[13px] font-medium tracking-wide text-[#756B75]">{title}</h3>
      ) : null}
      <div className="space-y-[var(--spacing-xl)]">{children}</div>
    </section>
  );
}

function FormFieldLabel({
  children,
  hint,
}: {
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="text-[15px] font-medium text-[#302831]">{children}</span>
      {hint ? <span className="text-[12px] font-normal text-[#756B75]">{hint}</span> : null}
    </div>
  );
}

function CustomOptionAdder({
  onAdd,
  placeholder,
}: {
  onAdd: (raw: string) => Promise<void>;
  placeholder: string;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const raw = value.trim();
    if (!raw || busy) return;
    setBusy(true);
    try {
      await onAdd(raw);
      setValue("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex max-w-sm items-center gap-2">
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder={placeholder}
        className="min-w-0 flex-1 rounded-full border border-[#DDDDDD] bg-white px-3 py-1.5 text-[13px] text-[#756B75] placeholder:text-[#756B75] focus:border-[#63465E] focus:outline-none focus:ring-1 focus:ring-[#63465E]/20"
      />
      <button
        type="button"
        onClick={() => void submit()}
        disabled={busy || value.trim() === ""}
        className="shrink-0 rounded-full border border-[#DDDDDD] px-3 py-1.5 text-[13px] font-medium text-[#756B75] transition hover:bg-[#EDE5EC] disabled:opacity-40"
      >
        Hinzufügen
      </button>
    </div>
  );
}

function ChoiceChips({
  options,
  selected,
  onToggle,
  customLabels = [],
  onRemoveCustom,
}: {
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  customLabels?: string[];
  onRemoveCustom?: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group">
      {options.map((option) => {
        const isOn = selected.includes(option);
        const isCustom = customLabels.includes(option);
        return (
          <div
            key={option}
            className={`inline-flex max-w-full items-center rounded-full ${
              isOn
                ? "bg-[#63465E] text-white"
                : "border border-[#DDDDDD] bg-white text-[#302831]"
            }`}
          >
            <button
              type="button"
              aria-pressed={isOn}
              onClick={() => onToggle(option)}
              className={`max-w-full truncate px-3 py-1.5 text-left text-[13px] leading-snug transition ${
                isOn ? "text-white" : "text-[#756B75] hover:bg-[#F8F6F8]"
              } ${isCustom ? "pr-1" : ""}`}
            >
              {option}
            </button>
            {isCustom && onRemoveCustom ? (
              <button
                type="button"
                onClick={() => onRemoveCustom(option)}
                className={`mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                  isOn ? "text-white/80 hover:bg-white/15" : "text-[#756B75] hover:bg-[#EDE5EC]"
                }`}
                aria-label={`${option} entfernen`}
              >
                <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export default function DiaryPage() {
  const { t } = useRoleText();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [entries, setEntries] = useState<Record<string, DiaryEntry>>({});
  const [journalDays, setJournalDays] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const openedTodayFromQuery = useRef(false);

  // Eigene Auffälligkeiten/Auslöser, die zur Auswahlliste hinzugekommen sind
  const [customOptions, setCustomOptions] = useState<SeizureCustomOptions>(EMPTY_CUSTOM_OPTIONS);

  // Lade Einträge vom Backend beim Mount
  useEffect(() => {
    loadSeizureData();
  }, []);

  useEffect(() => {
    // Cache zuerst zeigen, damit die Liste offline und beim Laden verfügbar bleibt
    setCustomOptions(loadCachedCustomOptions());

    let cancelled = false;

    const migrateLegacyOptions = async (current: SeizureCustomOptions): Promise<SeizureCustomOptions> => {
      let next = current;
      const legacy: Array<{ kind: SeizureCustomOptionKind; key: string; builtIn: readonly string[] }> = [
        { kind: "after_effect", key: "diary-custom-after-effects", builtIn: afterEffectsOptions },
        { kind: "trigger", key: "diary-custom-triggers", builtIn: triggerOptions },
      ];

      for (const item of legacy) {
        const labels = newCustomLabels(
          loadLegacyCustomLabels(item.key).join(","),
          item.kind === "after_effect" ? next.after_effects : next.triggers,
          item.builtIn
        );
        if (labels.length > 0) {
          const response = await seizureOptionApi.add({ kind: item.kind, labels });
          next = response.data;
        }
        localStorage.removeItem(item.key);
      }

      return next;
    };

    void (async () => {
      try {
        if (typeof seizureOptionApi?.getAll !== "function") return;
        const response = await seizureOptionApi.getAll();
        if (cancelled) return;
        const merged = await migrateLegacyOptions(response.data);
        if (cancelled) return;
        setCustomOptions(merged);
        cacheCustomOptions(merged);
      } catch {
        // Ohne Verbindung bleibt der Cache sichtbar
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Eigene Einträge stehen in der Auswahlliste immer oben
  const customAfterEffectLabels = useMemo(
    () => customOptions.after_effects.map((option) => option.label),
    [customOptions.after_effects]
  );
  const customTriggerLabels = useMemo(
    () => customOptions.triggers
      .map((option) => option.label)
      .filter((label) => !(label.trim().toLowerCase() in RETIRED_TRIGGER_LABELS)),
    [customOptions.triggers]
  );
  const afterEffectsChoices = useMemo(
    () => [...customAfterEffectLabels, ...afterEffectsOptions],
    [customAfterEffectLabels]
  );
  const triggerChoices = useMemo(
    () => [...customTriggerLabels, ...triggerOptions],
    [customTriggerLabels]
  );

  const applyCustomOptions = (options: SeizureCustomOptions) => {
    setCustomOptions(options);
    cacheCustomOptions(options);
  };

  /** Neu eingetippte Angaben im Backend hinterlegen, damit sie künftig oben in der Auswahl stehen */
  const persistCustomOptions = async () => {
    const additions: Array<{ kind: SeizureCustomOptionKind; labels: string[] }> = [
      {
        kind: "after_effect",
        labels: newCustomLabels(
          formData.customAfterEffects,
          customOptions.after_effects,
          afterEffectsOptions
        ),
      },
      {
        kind: "trigger",
        labels: newCustomLabels(formData.customTriggers, customOptions.triggers, triggerOptions),
      },
    ];

    for (const addition of additions) {
      if (addition.labels.length === 0) continue;
      try {
        const response = await seizureOptionApi.add(addition);
        applyCustomOptions(response.data);
      } catch {
        // Der Anfall selbst wurde gespeichert – die Angabe fehlt dann nur in der Auswahlliste
      }
    }
  };

  const addCustomOptionToList = async (kind: SeizureCustomOptionKind, raw: string) => {
    const existing = kind === "after_effect" ? customOptions.after_effects : customOptions.triggers;
    const builtIn = kind === "after_effect" ? afterEffectsOptions : triggerOptions;
    const labels = newCustomLabels(raw, existing, builtIn);
    const toSelect = labels.length > 0 ? labels : splitCustomEntries(raw);

    if (labels.length > 0) {
      try {
        const response = await seizureOptionApi.add({ kind, labels });
        applyCustomOptions(response.data);
      } catch (error: any) {
        toastService.show(
          error?.message || "Angabe konnte nicht zur Liste hinzugefügt werden",
          "error"
        );
        return;
      }
    }

    setFormData((prev) => {
      const current = kind === "after_effect" ? prev.afterEffects : prev.triggers;
      const merged = [...current];
      for (const label of toSelect) {
        const match =
          [...existing.map((option) => option.label), ...builtIn].find(
            (item) => item.toLowerCase() === label.toLowerCase()
          ) ?? label;
        if (!merged.some((item) => item.toLowerCase() === match.toLowerCase())) {
          merged.push(match);
        }
      }
      return kind === "after_effect"
        ? { ...prev, afterEffects: merged }
        : { ...prev, triggers: merged };
    });
  };

  const handleRemoveCustomOption = async (kind: SeizureCustomOptionKind, label: string) => {
    const list = kind === "after_effect" ? customOptions.after_effects : customOptions.triggers;
    const option = list.find((entry) => entry.label === label);
    if (!option) return;

    try {
      const response = await seizureOptionApi.remove(option.id);
      applyCustomOptions(response.data);
    } catch (error: any) {
      toastService.show(
        error?.message || "Eintrag konnte nicht aus der Liste entfernt werden",
        "error"
      );
      return;
    }

    setFormData((prev) =>
      kind === "after_effect"
        ? { ...prev, afterEffects: prev.afterEffects.filter((value) => value !== label) }
        : { ...prev, triggers: prev.triggers.filter((value) => value !== label) }
    );
  };

  const loadSeizureData = async () => {
    try {
      setIsLoading(true);
      if (typeof seizureApi?.getAll !== "function") {
        setIsLoading(false);
        return;
      }
      const [response, journalResponse] = await Promise.all([
        seizureApi.getAll(),
        journalApi.getAll().catch(() => ({ data: [] as { created_at: string }[] })),
      ]);
      const journalDates = new Set<string>();
      for (const item of journalResponse.data ?? []) {
        if (!item?.created_at) continue;
        journalDates.add(format(parseISO(item.created_at), "yyyy-MM-dd"));
      }
      setJournalDays(journalDates);
      
      // Konvertiere Backend-Daten in das lokale Format
      const loadedEntries: Record<string, DiaryEntry> = {};
      
      response.data.forEach((seizure) => {
        const dateStr = calendarDateFromApi(seizure.date);
        
        if (!loadedEntries[dateStr]) {
          loadedEntries[dateStr] = {
            hasSeizure: true,
            hasEmergencyMed: false,
            seizureCount: 0,
            emergencyCount: 0,
            seizures: [],
          };
        }
        
        // Konvertiere Seizure zu SeizureFormData
        const seizureTime = clockTimeFromApi(seizure.time);
        const seizureData: SeizureFormData = {
          id: seizure.id,
          type: Array.isArray(seizure.type) ? seizure.type : [],
          customType: seizure.custom_type || "",
          multipleSeizures: (seizure.seizure_count || 1) > 1 ? "ja" : "nein",
          time: seizureTime,
          timeFrom: seizureTime,
          timeTo: seizureTime,
          feltBefore: seizure.felt_before || "",
          feltSymptoms: seizure.felt_symptoms || "",
          seizureCount: String(seizure.seizure_count || 1),
          durationMinutes: seizure.duration_minutes ? String(seizure.duration_minutes) : "",
          durationSeconds: seizure.duration_seconds ? String(seizure.duration_seconds) : "",
          afterEffects: Array.isArray(seizure.after_effects) ? seizure.after_effects : [],
          customAfterEffects: seizure.custom_after_effects || "",
          triggers: remapTriggerLabels(Array.isArray(seizure.triggers) ? seizure.triggers : []),
          customTriggers: remapTriggerLabels(splitCustomEntries(seizure.custom_triggers || "")).join(", "),
          emergencyMed: seizure.emergency_med ? "ja" : "nein",
          emergencyMedName: seizure.emergency_med_name || "",
          emergencyMedDose: "",
          video: null,
        };
        
        loadedEntries[dateStr].seizures.push(seizureData);
      });

      // Aggregate pro Tag korrekt berechnen (über ALLE Seizures des Tages)
      for (const dateStr of Object.keys(loadedEntries)) {
        const entry = loadedEntries[dateStr];
        entry.seizureCount = entry.seizures.length;
        entry.hasEmergencyMed = entry.seizures.some(
          (s) => s.emergencyMed === "ja"
        );
        entry.emergencyCount = entry.hasEmergencyMed ? 1 : 0;
      }
      
      setEntries(loadedEntries);
      
      // Auch in localStorage als Backup speichern
      localStorage.setItem("diary-entries", JSON.stringify(loadedEntries));
    } catch (error: any) {
      console.error("Fehler beim Laden der Seizure-Daten:", error);
      // Fallback: Versuche localStorage zu laden
      const stored = localStorage.getItem("diary-entries");
      if (stored) {
        try {
          setEntries(JSON.parse(stored));
        } catch {
          // ignore parse errors
        }
      }
      toastService.show(
        "Fehler beim Laden der Daten. Verwende lokale Daten.",
        "warning"
      );
    } finally {
      setIsLoading(false);
    }
  };

  const saveSeizureToBackend = async (
    date: string,
    seizureData: SeizureFormData,
    isUpdate: boolean = false
  ) => {
    try {
      setIsSaving(true);
      
      const payload = {
        date,
        time: clockTimeFromApi(seizureData.time) || undefined,
        type: seizureData.type.length > 0 ? seizureData.type : undefined,
        custom_type: seizureData.customType || undefined,
        felt_before: seizureData.feltBefore || undefined,
        felt_symptoms: seizureData.feltSymptoms || undefined,
        seizure_count: parseInt(seizureData.seizureCount) || 1,
        duration_minutes: seizureData.durationMinutes ? parseInt(seizureData.durationMinutes) : undefined,
        duration_seconds: seizureData.durationSeconds ? parseInt(seizureData.durationSeconds) : undefined,
        after_effects: seizureData.afterEffects.length > 0 ? seizureData.afterEffects : undefined,
        custom_after_effects: seizureData.customAfterEffects || undefined,
        triggers: seizureData.triggers.length > 0 ? seizureData.triggers : undefined,
        custom_triggers: seizureData.customTriggers || undefined,
        emergency_med: seizureData.emergencyMed === "ja",
        emergency_med_name: seizureData.emergencyMed === "ja" ? (seizureData.emergencyMedName || "") : undefined,
        video_path: undefined, // Video-Upload noch nicht implementiert
      };

      if (isUpdate && seizureData.id) {
        // Update bestehenden Eintrag
        await seizureApi.update(seizureData.id, payload);
      } else {
        // Erstelle neuen Eintrag
        await seizureApi.create(payload);
      }
      
    } catch (error: any) {
      console.error("Fehler beim Speichern:", error);
      toastService.show(
        error.message || "Fehler beim Speichern der Daten",
        "error"
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Speichere Einträge in localStorage als Backup
  useEffect(() => {
    if (Object.keys(entries).length > 0) {
      localStorage.setItem("diary-entries", JSON.stringify(entries));
    }
  }, [entries]);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [viewingDate, setViewingDate] = useState<Date | null>(null); // Datum, dessen Details angezeigt werden
  const [editingSeizureIndex, setEditingSeizureIndex] = useState<number | null>(null); // Index des zu bearbeitenden Anfalls
  const [typeError, setTypeError] = useState<string>(""); // Fehlermeldung für Typ-Feld
  const typeFieldRef = useRef<HTMLDivElement>(null); // Ref für Typ-Feld-Container (inkl. Fehlermeldung)
  const getCurrentTime = () => {
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  };

  const calculateTimeForMultipleSeizures = (selectedDate: Date, existingSeizures: SeizureFormData[]): string => {
    // Wenn es bereits Einträge gibt, verteile die Zeiten gleichmäßig über den Tag
    if (existingSeizures.length > 0) {
      const times = existingSeizures
        .map(s => s.time)
        .filter(t => t && t.trim() !== '')
        .map(t => {
          const [hours, minutes] = t.split(':').map(Number);
          return hours * 60 + minutes; // Minuten seit Mitternacht
        })
        .filter(t => !isNaN(t))
        .sort((a, b) => a - b);
      
      if (times.length > 0) {
        // Finde die größte Lücke zwischen den Zeiten
        let maxGap = 0;
        let bestTime = times[0] - 60; // 1 Stunde vor dem ersten
        
        for (let i = 0; i < times.length; i++) {
          const next = times[i + 1] || (24 * 60); // Ende des Tages
          const gap = next - times[i];
          if (gap > maxGap) {
            maxGap = gap;
            bestTime = times[i] + Math.floor(gap / 2);
          }
        }
        
        // Prüfe auch Lücke zwischen letztem und erstem (über Mitternacht)
        const gapToNextDay = (24 * 60) - times[times.length - 1] + times[0];
        if (gapToNextDay > maxGap) {
          bestTime = (times[times.length - 1] + Math.floor(gapToNextDay / 2)) % (24 * 60);
        }
        
        // Stelle sicher, dass die Zeit im gültigen Bereich liegt
        if (bestTime < 0) bestTime = 0;
        if (bestTime >= 24 * 60) bestTime = (24 * 60) - 1;
        
        const hours = Math.floor(bestTime / 60);
        const minutes = bestTime % 60;
        return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
      }
    }
    
    // Sonst aktuelle Uhrzeit
    return getCurrentTime();
  };

  const [formData, setFormData] = useState<SeizureFormData>({
    type: [],
    customType: "",
    multipleSeizures: "nein",
    time: getCurrentTime(),
    timeFrom: getCurrentTime(),
    timeTo: getCurrentTime(),
    feltBefore: "",
    feltSymptoms: "",
    seizureCount: "1",
    durationMinutes: "",
    durationSeconds: "",
    afterEffects: [],
    customAfterEffects: "",
    triggers: [],
    customTriggers: "",
    emergencyMed: "",
    emergencyMedName: "",
    emergencyMedDose: "",
    video: null,
  });

  const monthStart = startOfMonth(currentDate);
  const monthEnd = endOfMonth(currentDate);
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });

  // Get first day of week (0 = Sunday, 1 = Monday, etc.)
  const firstDayOfWeek = getDay(monthStart);
  // Adjust to Monday = 0
  const adjustedFirstDay = firstDayOfWeek === 0 ? 6 : firstDayOfWeek - 1;

  // Add empty cells for days before month starts
  const emptyDays = Array.from({ length: adjustedFirstDay }, (_, i) => null);

  const handlePreviousMonth = () => {
    setCurrentDate(subMonths(currentDate, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(addMonths(currentDate, 1));
  };

  const summaryRef = useRef<HTMLDivElement>(null);

  const openNewEntryForm = (day: Date) => {
    const dayKey = format(day, "yyyy-MM-dd");
    const existingSeizures = entries[dayKey]?.seizures || [];
    setSelectedDate(day);
    setViewingDate(day);
    setEditingSeizureIndex(null);
    setFormData({
      type: [],
      customType: "",
      multipleSeizures: "nein",
      time: calculateTimeForMultipleSeizures(day, existingSeizures),
      timeFrom: calculateTimeForMultipleSeizures(day, existingSeizures),
      timeTo: calculateTimeForMultipleSeizures(day, existingSeizures),
      feltBefore: "",
      feltSymptoms: "",
      seizureCount: "1",
      durationMinutes: "",
      durationSeconds: "",
      afterEffects: [],
      customAfterEffects: "",
      triggers: [],
      customTriggers: "",
      emergencyMed: "",
      emergencyMedName: "",
      emergencyMedDose: "",
      video: null,
    });
    setShowMoreDetails(false);
    setIsModalOpen(true);
  };

  const handleDayClick = (day: Date) => {
    setViewingDate(day);
    requestAnimationFrame(() => {
      summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    openNewEntryForm(day);
  };

  useEffect(() => {
    if (isLoading || openedTodayFromQuery.current) return;
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("heute") !== "1") return;
    openedTodayFromQuery.current = true;
    handleDayClick(new Date());
    window.history.replaceState({}, "", "/diary/anfaelle");
    // Nur nach dem Laden auslösen, damit der heutige Tag einmal geöffnet wird.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading]);

  // Funktion zum Löschen eines einzelnen Anfalls
  const handleDeleteSeizure = async (seizureId: number | undefined, date: Date) => {
    if (!seizureId) return;
    
    try {
      await seizureApi.delete(seizureId);
      
      // Entferne den Anfall aus den Einträgen
      const dayKey = format(date, "yyyy-MM-dd");
      setEntries((prev) => {
        const updated = { ...prev };
        if (updated[dayKey]) {
          updated[dayKey].seizures = updated[dayKey].seizures.filter(s => s.id !== seizureId);
          
          // Wenn keine Anfälle mehr vorhanden, entferne den Tag
          if (updated[dayKey].seizures.length === 0) {
            delete updated[dayKey];
            setViewingDate(null);
          } else {
            // Aktualisiere Statistiken
            updated[dayKey].hasSeizure = updated[dayKey].seizures.length > 0;
            updated[dayKey].seizureCount = updated[dayKey].seizures.reduce(
              (sum, s) => sum + parseInt(s.seizureCount || "1", 10),
              0
            );
            updated[dayKey].hasEmergencyMed = updated[dayKey].seizures.some(
              s => s.emergencyMed === "yes" || s.emergencyMed === "ja"
            );
          }
        }
        return updated;
      });
      
      toastService.show("Anfall erfolgreich gelöscht", "success");
      
      // Lade Daten neu, um sicherzustellen, dass alles synchron ist
      await loadSeizureData();
    } catch (error: any) {
      console.error("Fehler beim Löschen:", error);
      toastService.show(
        error.message || "Fehler beim Löschen des Anfalls",
        "error"
      );
    }
  };

  // Calculate monthly statistics
  const monthlyStats = (() => {
    const monthEntries = Object.entries(entries).filter(([key]) => {
      const entryDate = new Date(key);
      return (
        entryDate.getMonth() === currentDate.getMonth() &&
        entryDate.getFullYear() === currentDate.getFullYear()
      );
    });

    const totalSeizures = monthEntries.reduce((sum, [_, entry]) => sum + (entry.seizureCount || 0), 0);
    const totalEmergencyMeds = monthEntries.reduce((sum, [_, entry]) => sum + (entry.emergencyCount || 0), 0);
    const emergencyDates = monthEntries
      .filter(([_, entry]) => (entry.emergencyCount || 0) > 0)
      .map(([key]) => key);

    return {
      totalSeizures,
      totalEmergencyMeds,
      emergencyDates,
    };
  })();

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedDate(null);
    setEditingSeizureIndex(null);
    setTypeError("");
    setFormData({
      type: [],
      customType: "",
      multipleSeizures: "nein",
      time: getCurrentTime(),
      timeFrom: getCurrentTime(),
      timeTo: getCurrentTime(),
      feltBefore: "",
      feltSymptoms: "",
      seizureCount: "1",
      durationMinutes: "",
      durationSeconds: "",
      afterEffects: [],
      customAfterEffects: "",
      triggers: [],
      customTriggers: "",
      emergencyMed: "",
      emergencyMedName: "",
      emergencyMedDose: "",
      video: null,
    });
  };

  const handleAddNewSeizure = (date: Date) => {
    openNewEntryForm(date);
  };

  const handleEditSeizure = (date: Date, index: number) => {
    const dayKey = format(date, "yyyy-MM-dd");
    const entry = entries[dayKey];
    if (entry?.seizures && entry.seizures[index]) {
      const seizureData = entry.seizures[index];
      setSelectedDate(date);
      setEditingSeizureIndex(index);
      setFormData({
        ...seizureData,
        multipleSeizures: seizureData.multipleSeizures || ((parseInt(seizureData.seizureCount || "1", 10) > 1) ? "ja" : "nein"),
        timeFrom: seizureData.timeFrom || seizureData.time || getCurrentTime(),
        timeTo: seizureData.timeTo || seizureData.time || getCurrentTime(),
        type: Array.isArray(seizureData.type) ? seizureData.type : [],
        afterEffects: Array.isArray(seizureData.afterEffects) ? seizureData.afterEffects : [],
        triggers: Array.isArray(seizureData.triggers) ? seizureData.triggers : [],
        emergencyMed: seizureData.emergencyMed === "yes" ? "ja" : (seizureData.emergencyMed === "no" ? "nein" : seizureData.emergencyMed || ""),
      });
      setViewingDate(date);
      setShowMoreDetails(
        Boolean(
          seizureData.feltBefore ||
          (seizureData.afterEffects && seizureData.afterEffects.length > 0) ||
          seizureData.customAfterEffects ||
          (seizureData.triggers && seizureData.triggers.length > 0) ||
          seizureData.customTriggers
        )
      );
      setIsModalOpen(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDate) return;

    // Validierung: Mindestens Anfallstyp aus Liste oder eigener Typ
    const hasTypeSelected = Array.isArray(formData.type) && formData.type.length > 0;
    const hasCustomType = formData.customType.trim() !== "";

    if (!hasTypeSelected && !hasCustomType) {
      setTypeError(t("Bitte wähle einen Anfallstyp aus der Liste oder gib einen eigenen Typ ein."));
      setTimeout(() => {
        typeFieldRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        const firstChoice = typeFieldRef.current?.querySelector("button");
        firstChoice?.focus();
      }, 100);
      return;
    }
    setTypeError("");

    const dayKey = format(selectedDate, "yyyy-MM-dd");
    const hasSeizure = (Array.isArray(formData.type) && formData.type.length > 0) || formData.customType !== "";
    const hasEmergencyMed = formData.emergencyMed === "ja" && formData.emergencyMedName !== "";

    // Bestimme, ob Update oder Create
    const existingEntry = entries[dayKey];
    const existingSeizures = existingEntry?.seizures || [];
    const isUpdate = editingSeizureIndex !== null && editingSeizureIndex >= 0 && editingSeizureIndex < existingSeizures.length;
    
    let updatedSeizures: SeizureFormData[];
    let seizuresToSave: SeizureFormData[] = [];
    
    if (isUpdate) {
      // Bearbeite bestehenden Anfall
      const existingSeizure = existingSeizures[editingSeizureIndex!];
      updatedSeizures = [...existingSeizures];
      // Behalte die ID beim Update
      updatedSeizures[editingSeizureIndex!] = { ...formData, id: existingSeizure.id };
      
      // Speichere im Backend (Update) - außerhalb von setEntries
      seizuresToSave = [{ ...formData, id: existingSeizure.id }];
    } else {
      // Füge neue Anfälle hinzu
      const newSeizures: SeizureFormData[] = [];
      
      if (formData.multipleSeizures === "ja") {
        // Mehrere Anfälle: Verteile über Zeitraum von/bis
        const seizureCount = Math.max(1, Number.parseInt(formData.seizureCount || "1", 10));
        const [fromHours, fromMinutes] = (formData.timeFrom || getCurrentTime()).split(':').map(Number);
        const [toHours, toMinutes] = (formData.timeTo || getCurrentTime()).split(':').map(Number);
        const fromTimeInMinutes = fromHours * 60 + fromMinutes;
        const toTimeInMinutes = toHours * 60 + toMinutes;
        
        // Berechne Zeitabstände
        let timeSpan = toTimeInMinutes - fromTimeInMinutes;
        if (timeSpan < 0) {
          // Zeitraum überschreitet Mitternacht
          timeSpan = (24 * 60) - fromTimeInMinutes + toTimeInMinutes;
        }
        
        const interval = seizureCount > 1 ? Math.floor(timeSpan / (seizureCount - 1)) : 0;
        
        for (let i = 0; i < seizureCount; i++) {
          let seizureTimeInMinutes = fromTimeInMinutes + (i * interval);
          if (seizureTimeInMinutes >= 24 * 60) {
            seizureTimeInMinutes = seizureTimeInMinutes % (24 * 60);
          }
          
          const hours = Math.floor(seizureTimeInMinutes / 60);
          const minutes = seizureTimeInMinutes % 60;
          const calculatedTime = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
          
          const seizureData = {
            ...formData,
            time: calculatedTime,
            seizureCount: "1", // Jeder Eintrag repräsentiert einen Anfall
            multipleSeizures: "ja",
          };
          
          // Notfallmedikament nur beim ersten Anfall
          if (i > 0) {
            seizureData.emergencyMed = "";
            seizureData.emergencyMedName = "";
            seizureData.emergencyMedDose = "";
          }
          
          newSeizures.push(seizureData);
        }
      } else {
        // Einzelner Anfall: Verwende time und Dauer
        const seizureData = {
          ...formData,
          time: formData.time || getCurrentTime(),
          seizureCount: "1",
          multipleSeizures: "nein",
        };
        newSeizures.push(seizureData);
      }
      
      // Sortiere nach Zeit (chronologisch)
      newSeizures.sort((a, b) => {
        const [aHours, aMinutes] = a.time.split(':').map(Number);
        const [bHours, bMinutes] = b.time.split(':').map(Number);
        return (aHours * 60 + aMinutes) - (bHours * 60 + bMinutes);
      });
      
      updatedSeizures = [...existingSeizures, ...newSeizures];
      seizuresToSave = newSeizures;
    }
    
    // Aktualisiere den State
    setEntries((prev) => {
      // Berechne neue Statistiken basierend auf allen Anfällen
      // Jeder Eintrag repräsentiert jetzt einen Anfall (seizureCount ist immer "1" pro Eintrag)
      const totalSeizureCount = updatedSeizures.length;
      
      // Notfallmedikament: Zähle nur, ob an diesem Tag überhaupt eines eingenommen wurde (0 oder 1)
      const totalEmergencyCount = updatedSeizures.some(
        (s) => s.emergencyMed === "ja" && s.emergencyMedName !== ""
      ) ? 1 : 0;
      
      return {
        ...prev,
        [dayKey]: {
          hasSeizure: updatedSeizures.length > 0,
          hasEmergencyMed: totalEmergencyCount > 0,
          seizureCount: totalSeizureCount,
          emergencyCount: totalEmergencyCount,
          seizures: updatedSeizures,
        },
      };
    });

    // Speichere im Backend - außerhalb von setEntries
    try {
      if (isUpdate && seizuresToSave.length > 0) {
        await saveSeizureToBackend(dayKey, seizuresToSave[0], true);
      } else {
        for (const seizure of seizuresToSave) {
          await saveSeizureToBackend(dayKey, seizure, false);
        }
      }
      // Eigene Angaben serverseitig merken, damit sie auf allen Geräten oben in der Auswahl stehen
      await persistCustomOptions();
      // Nach erfolgreichem Speichern: Daten vom Backend neu laden (IDs + Konsistenz)
      await loadSeizureData();
    } catch (error) {
      // Fehler wird bereits in saveSeizureToBackend behandelt
      console.error("Fehler beim Speichern:", error);
    }

    const savedDay = selectedDate;
    handleCloseModal();
    if (savedDay) setViewingDate(savedDay);
  };

  const handleAfterEffectChange = (value: string) => {
    setFormData((prev) => ({
      ...prev,
      afterEffects: prev.afterEffects.includes(value)
        ? prev.afterEffects.filter((item) => item !== value)
        : [...prev.afterEffects, value],
    }));
  };

  const handleTriggerChange = (value: string) => {
    setFormData((prev) => ({
      ...prev,
      triggers: prev.triggers.includes(value)
        ? prev.triggers.filter((item) => item !== value)
        : [...prev.triggers, value],
    }));
  };

  const handleTypeChange = (value: string) => {
    setTypeError("");
    setFormData((prev) => ({
      ...prev,
      type: prev.type.includes(value)
        ? prev.type.filter((item) => item !== value)
        : [...prev.type, value],
    }));
  };

  const weekDays = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

  if (isLoading) {
    return (
      <ProtectedRoute>
        <div className="flex min-h-screen items-center justify-center">
          <div className="text-body text-foreground-600">Lädt Daten...</div>
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <div data-form-revision={FORM_REVISION} className="min-h-screen pb-20 xl:pb-0 text-foreground-900" style={{ background: "#F8F6F8" }}>
      <div
        className="content-shell mx-auto w-full max-w-4xl px-4 py-[var(--spacing-s)] sm:px-6 sm:py-[var(--spacing-m)] md:py-[var(--spacing-l)] lg:px-8 lg:py-[var(--spacing-xl)]"
        style={{ width: "100%", maxWidth: "56rem" }}
      >
      <div className="flex flex-col gap-[var(--spacing-m)] sm:gap-[var(--spacing-l)] md:gap-[var(--spacing-xl)]">
        <div>
          <h1 className="text-h4 sm:text-h3 font-semibold leading-tight tracking-tight text-center pt-[var(--spacing-s)] pb-[var(--spacing-2xs)]" style={{ color: "#302831" }}>
            Anfallstagebuch
          </h1>
          <div className="mt-[var(--spacing-s)]">
            <DiarySwitcher />
          </div>
        </div>

        <div className="relative z-10 w-full">
          <div className="flex w-fit max-w-full items-center gap-1 rounded-full bg-[#EDE5EC] px-1 py-[3px]">
            <button
              type="button"
              onClick={handlePreviousMonth}
              className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[#756B75] hover:text-[#302831] transition-colors"
              aria-label="Vorheriger Monat"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setCurrentDate(new Date())}
              className="min-w-[9rem] px-2 text-center text-[13px] font-medium text-[#302831]"
              aria-label="Aktueller Monat"
            >
              {format(currentDate, "MMMM yyyy", { locale: de })}
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[#756B75] hover:text-[#302831] transition-colors"
              aria-label="Nächster Monat"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>

        {/* Calendar Grid */}
        <div className="rounded-2xl p-[var(--spacing-s)] sm:p-[var(--spacing-m)]" style={{ background: "#FFFFFF" }}>
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-[var(--spacing-2xs)] mb-[var(--spacing-xs)]">
            {weekDays.map((day) => (
              <div
                key={day}
                className="text-center text-body-small font-medium text-foreground-400 py-1"
              >
                {day}
              </div>
            ))}
          </div>

          {/* Calendar Days */}
          <div className="grid grid-cols-7 gap-[var(--spacing-2xs)]">
            {/* Empty cells for days before month starts */}
            {emptyDays.map((_, index) => (
              <div key={`empty-${index}`} className="aspect-square" />
            ))}

            {/* Days of the month */}
            {daysInMonth.map((day) => {
              const dayKey = format(day, "yyyy-MM-dd");
              const entry = entries[dayKey];
              const isCurrentDay = isToday(day);
              const isSelected = viewingDate ? format(viewingDate, "yyyy-MM-dd") === dayKey : false;
              const hasSeizure = entry?.hasSeizure;
              const hasEmergency = entry?.hasEmergencyMed;
              const hasJournal = journalDays.has(dayKey);

              let cellClass = "bg-transparent text-foreground-700 hover:bg-[#E6EBE2]/50";

              if (isSelected) {
                cellClass = "bg-[#63465E] text-white ring-1 ring-[#63465E]";
              } else if (isCurrentDay) {
                cellClass = "bg-[#E6EBE2] text-[#302831] ring-1 ring-[#63465E]";
              }

              return (
                <button
                  key={dayKey}
                  onClick={() => handleDayClick(day)}
                  className={`
                    relative aspect-square rounded-xl transition-all duration-200
                    ${cellClass}
                    hover:ring-1 hover:ring-[#63465E]/40
                    ${entry || hasJournal ? "font-medium" : "font-normal"}
                  `}
                >
                  <div className="flex flex-col items-center justify-center h-full">
                    <span className="text-body sm:text-h5">{format(day, "d")}</span>
                    {(hasSeizure || hasEmergency || hasJournal) && (
                      <div className="flex items-center justify-center gap-[3px] mt-[1px]">
                        {hasSeizure && <span className="block h-[5px] w-[5px] rounded-full bg-[#B8323C]" />}
                        {hasEmergency && <span className="block h-[5px] w-[5px] rounded-full bg-[#A66B13]" />}
                        {hasJournal && <span className="block h-[5px] w-[5px] rounded-full bg-[#92A58C]" />}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-[var(--spacing-m)] text-[12px] text-[#756B75]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[6px] w-[6px] rounded-full bg-[#B8323C]" />
            Anfall
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[6px] w-[6px] rounded-full bg-[#A66B13]" />
            Notfallmedikament
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[6px] w-[6px] rounded-full bg-[#92A58C]" />
            Gedanken
          </span>
        </div>

        <p className="text-body-small text-foreground-600 text-center px-[var(--spacing-m)] mt-[var(--spacing-s)]">
          {t("Tippe auf einen Tag, um einen Anfall einzutragen.")}
        </p>

        <div className="mx-auto mt-4 w-fit max-w-full rounded-2xl bg-white px-4 py-3">
          <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wide text-[#756B75]">
            {format(currentDate, "MMMM yyyy", { locale: de })}
          </h3>
          <div className="flex items-center gap-4">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[15px] font-semibold text-[#B8323C]">{monthlyStats.totalSeizures}</span>
              <span className="text-[12px] text-[#756B75]">Anfälle</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[15px] font-semibold text-[#A66B13]">{monthlyStats.totalEmergencyMeds}</span>
              <span className="text-[12px] text-[#756B75]">Notfallmedikamente</span>
            </div>
          </div>
          {monthlyStats.emergencyDates.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              <span className="text-[11px] text-[#756B75]">Verabreicht am</span>
              {monthlyStats.emergencyDates.map((date) => (
                <span key={date} className="text-[11px] text-[#756B75]">
                  {format(new Date(date), "dd.MM.")}
                </span>
              ))}
            </div>
          )}
        </div>

        {viewingDate && (() => {
          const dayKey = format(viewingDate, "yyyy-MM-dd");
          const seizures = entries[dayKey]?.seizures || [];
          const types = [...new Set(seizures.flatMap((seizure) => {
            const labels = Array.isArray(seizure.type) ? [...seizure.type] : [];
            if (seizure.customType) labels.push(seizure.customType);
            return labels.filter(Boolean);
          }))];
          const times = seizures.map((seizure) => seizure.time).filter(Boolean);
          const emergencyNames = [...new Set(
            seizures
              .filter((seizure) => seizure.emergencyMed === "yes" || seizure.emergencyMed === "ja")
              .map((seizure) => seizure.emergencyMedName)
              .filter(Boolean)
          )];
          const durationLabel = seizures
            .map((seizure) => {
              const minutes = parseInt(seizure.durationMinutes || "0", 10);
              const seconds = parseInt(seizure.durationSeconds || "0", 10);
              if (!minutes && !seconds) return null;
              if (minutes && seconds) return `${minutes} Min ${seconds} Sek`;
              if (minutes) return `${minutes} Min`;
              return `${seconds} Sek`;
            })
            .filter(Boolean)
            .join(", ");
          const triggers = [...new Set(seizures.flatMap((seizure) => {
            const labels = Array.isArray(seizure.triggers) ? [...seizure.triggers] : [];
            if (seizure.customTriggers) labels.push(seizure.customTriggers);
            return labels.filter(Boolean);
          }))];

          return (
            <div
              ref={summaryRef}
              className="mt-[var(--spacing-l)] rounded-2xl bg-white border border-[#DDDDDD] overflow-hidden"
            >
              <div className="flex items-center justify-between gap-3 border-b border-[#EDE5EC] px-4 py-3">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-[#756B75]">Zusammenfassung</p>
                  <h3 className="text-[15px] font-semibold text-[#302831]">
                    {format(viewingDate, "EEEE, dd.MM.yyyy", { locale: de })}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingDate(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[#756B75] hover:bg-[#EDE5EC] hover:text-[#302831]"
                  aria-label="Zusammenfassung schliessen"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="px-4 py-3 space-y-3">
                {seizures.length === 0 ? (
                  <p className="text-[13px] text-[#756B75]">Noch kein Eintrag an diesem Tag.</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-[11px] text-[#756B75]">Einträge</p>
                        <p className="text-[15px] font-semibold text-[#302831]">{seizures.length}</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#756B75]">Uhrzeit</p>
                        <p className="text-[13px] font-medium text-[#302831]">{times.length ? times.join(", ") : "—"}</p>
                      </div>
                      <div className="col-span-2">
                        <p className="text-[11px] text-[#756B75]">Anfallstyp</p>
                        <p className="text-[13px] font-medium text-[#302831]">{types.length ? types.join(", ") : "—"}</p>
                      </div>
                      {durationLabel ? (
                        <div>
                          <p className="text-[11px] text-[#756B75]">Dauer</p>
                          <p className="text-[13px] font-medium text-[#302831]">{durationLabel}</p>
                        </div>
                      ) : null}
                      <div>
                        <p className="text-[11px] text-[#756B75]">Notfallmedikament</p>
                        <p className="text-[13px] font-medium text-[#302831]">
                          {emergencyNames.length > 0 ? `Ja (${emergencyNames.join(", ")})` : "Nein"}
                        </p>
                      </div>
                      {triggers.length > 0 ? (
                        <div className="col-span-2">
                          <p className="text-[11px] text-[#756B75]">Auslöser</p>
                          <p className="text-[13px] font-medium text-[#302831]">{triggers.join(", ")}</p>
                        </div>
                      ) : null}
                    </div>

                    <ul className="divide-y divide-[#EDE5EC] rounded-xl border border-[#EDE5EC]">
                      {seizures.map((seizure, index) => {
                        const labels = [...(Array.isArray(seizure.type) ? seizure.type : [])];
                        if (seizure.customType) labels.push(seizure.customType);
                        return (
                          <li key={seizure.id ?? index} className="flex items-center justify-between gap-2 px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-[#302831]">
                                {seizure.time || "Ohne Uhrzeit"}
                              </p>
                              <p className="truncate text-[12px] text-[#756B75]">
                                {labels.length ? labels.join(", ") : "Typ nicht angegeben"}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleEditSeizure(viewingDate, index)}
                                className="rounded-lg px-2 py-1 text-[12px] font-medium text-[#63465E] hover:bg-[#EDE5EC]"
                              >
                                Bearbeiten
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSeizure(seizure.id, viewingDate)}
                                className="rounded-lg px-2 py-1 text-[12px] font-medium text-[#B8323C] hover:bg-[#F8E8EA]"
                              >
                                Löschen
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => handleAddNewSeizure(viewingDate)}
                  className="w-full scroll-mb-24 rounded-full bg-[#63465E] px-4 py-2.5 text-[13px] font-medium text-white transition hover:bg-[#51394D]"
                >
                  {seizures.length > 0 ? "Weiteren Eintrag hinzufügen" : "Eintrag hinzufügen"}
                </button>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Modal */}
      {isModalOpen && selectedDate && (
        <div className="modal-overlay">
          <div className="modal-container overflow-hidden" style={{ width: "100%", maxWidth: "56rem" }}>
            <div className="overflow-y-auto flex-1">
            <div className="sticky top-0 flex items-center justify-between gap-[var(--spacing-s)] border-b border-background-200/40 bg-white px-[var(--spacing-m)] py-[var(--spacing-s)]">
              <h2 className="text-h4 font-semibold text-[#302831] flex-1 min-w-0">
                Neuer Anfall eintragen
              </h2>
              <button
                type="button"
                onClick={handleCloseModal}
                className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-foreground-400 transition hover:bg-background-100 hover:text-foreground-700"
                aria-label="Schließen"
              >
                <svg
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>

            <form
              id="seizure-entry-form"
              onSubmit={handleSubmit}
              className="px-[var(--spacing-m)] py-[var(--spacing-m)] space-y-[var(--spacing-xl)]"
            >
              <FormSection>
              {/* Anfallstyp aus Liste */}
              <div ref={typeFieldRef} className="space-y-[var(--spacing-xs)]">
                <FormFieldLabel hint="Pflicht">Anfallstyp</FormFieldLabel>
                <ChoiceChips
                  options={seizureTypes}
                  selected={Array.isArray(formData.type) ? formData.type : []}
                  onToggle={handleTypeChange}
                />
                {typeError && (
                  <p className="text-body text-warning-600">{typeError}</p>
                )}
              </div>

              {/* Mehr als ein Anfall? */}
              <div className="space-y-[var(--spacing-xs)]">
                <FormFieldLabel>Mehr als ein Anfall?</FormFieldLabel>
                <div className="flex gap-[var(--spacing-s)]">
                  <label className="flex cursor-pointer items-center gap-[var(--spacing-2xs)]">
                    <input
                      type="radio"
                      name="multipleSeizures"
                      value="nein"
                      checked={formData.multipleSeizures === "nein"}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          multipleSeizures: e.target.value,
                        }))
                      }
                      className="h-4 w-4 text-primary-600 focus:ring-primary-500"
                    />
                    <span className="text-[13px] text-[#302831]">Nein</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-[var(--spacing-2xs)]">
                    <input
                      type="radio"
                      name="multipleSeizures"
                      value="ja"
                      checked={formData.multipleSeizures === "ja"}
                      onChange={(e) => {
                        const isJa = e.target.value === "ja";
                        setFormData((prev) => ({
                          ...prev,
                          multipleSeizures: e.target.value,
                          ...(isJa
                            ? {
                                timeFrom: `${(prev.timeFrom || "00:00").split(":")[0]}:00`,
                                timeTo: `${(prev.timeTo || "00:00").split(":")[0]}:00`,
                              }
                            : {}),
                        }));
                      }}
                      className="h-4 w-4 text-primary-600 focus:ring-primary-500"
                    />
                    <span className="text-[13px] text-[#302831]">Ja</span>
                  </label>
                </div>
              </div>

                {/* Wenn Nein: Uhrzeit und Dauer */}
                {formData.multipleSeizures === "nein" && (
                  <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
                    <div className="space-y-[var(--spacing-xs)]">
                      <FormFieldLabel>Uhrzeit</FormFieldLabel>
                      <div className="flex items-center gap-2">
                        <ScrollTimeSelect
                          options={hourOptions}
                          value={(formData.time || "00:00").split(":")[0]}
                          onChange={(h) => {
                            const m = (formData.time || "00:00").split(":")[1] || "00";
                            setFormData((prev) => ({ ...prev, time: `${h}:${m}` }));
                          }}
                          aria-label="Stunde"
                          className="w-[4.75rem] shrink-0"
                        />
                        <span className="text-[13px] font-medium text-[#756B75] shrink-0" aria-hidden="true">
                          :
                        </span>
                        <ScrollTimeSelect
                          options={minuteOptions}
                          value={roundMinuteToFive((formData.time || "00:00").split(":")[1] ?? "00")}
                          onChange={(m) => {
                            const h = (formData.time || "00:00").split(":")[0] || "00";
                            setFormData((prev) => ({ ...prev, time: `${h}:${m}` }));
                          }}
                          aria-label="Minute"
                          className="w-[4.75rem] shrink-0"
                        />
                      </div>
                    </div>
                    <div className="space-y-[var(--spacing-xs)]">
                      <FormFieldLabel>Dauer</FormFieldLabel>
                      <div className="flex gap-2">
                        <div className="relative w-[5.5rem] shrink-0">
                          <input
                            type="number"
                            min="0"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={formData.durationMinutes}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                durationMinutes: e.target.value,
                              }))
                            }
                            placeholder="Min"
                            className="w-full rounded-full border border-[#DDDDDD] bg-white px-3 py-1.5 text-[13px] text-[#756B75] placeholder:text-[#756B75] focus:border-[#63465E] focus:outline-none focus:ring-1 focus:ring-[#63465E]/20 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          {formData.durationMinutes && (
                            <button
                              type="button"
                              onClick={() =>
                                setFormData((prev) => ({ ...prev, durationMinutes: "" }))
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded text-foreground-400 hover:text-foreground-600"
                              aria-label="Löschen"
                            >
                              <svg
                                className="h-4 w-4"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={1.5}
                                  d="M6 18L18 6M6 6l12 12"
                                />
                              </svg>
                            </button>
                          )}
                        </div>
                        <div className="relative w-[5.5rem] shrink-0">
                          <input
                            type="number"
                            min="0"
                            max="59"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={formData.durationSeconds}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                durationSeconds: e.target.value,
                              }))
                            }
                            placeholder="Sek"
                            className="w-full rounded-full border border-[#DDDDDD] bg-white px-3 py-1.5 text-[13px] text-[#756B75] placeholder:text-[#756B75] focus:border-[#63465E] focus:outline-none focus:ring-1 focus:ring-[#63465E]/20 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          {formData.durationSeconds && (
                            <button
                              type="button"
                              onClick={() =>
                                setFormData((prev) => ({ ...prev, durationSeconds: "" }))
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded text-foreground-400 hover:text-foreground-600"
                              aria-label="Löschen"
                            >
                              <svg
                                className="h-4 w-4"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={1.5}
                                  d="M6 18L18 6M6 6l12 12"
                                />
                              </svg>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Wenn Ja: Zeitraum von/bis (nur Stunden) und Anzahl – Anfälle werden zwischen den Uhrzeiten verteilt */}
                {formData.multipleSeizures === "ja" && (
                  <>
                    <div className="space-y-[var(--spacing-xs)]">
                      <FormFieldLabel>Zeitraum: von / bis</FormFieldLabel>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] text-[#756B75] shrink-0">Von</span>
                          <ScrollTimeSelect
                            options={hourOptions}
                            value={(formData.timeFrom || "00:00").split(":")[0]}
                            onChange={(h) => setFormData((prev) => ({ ...prev, timeFrom: `${h}:00` }))}
                            aria-label="Von Stunde"
                            className="w-[4.75rem] shrink-0"
                          />
                          <span className="text-[13px] text-[#756B75] shrink-0">Uhr</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] text-[#756B75] shrink-0">Bis</span>
                          <ScrollTimeSelect
                            options={hourOptions}
                            value={(formData.timeTo || "00:00").split(":")[0]}
                            onChange={(h) => setFormData((prev) => ({ ...prev, timeTo: `${h}:00` }))}
                            aria-label="Bis Stunde"
                            className="w-[4.75rem] shrink-0"
                          />
                          <span className="text-[13px] text-[#756B75] shrink-0">Uhr</span>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-[var(--spacing-xs)]">
                      <FormFieldLabel>Anzahl der Anfälle</FormFieldLabel>
                      <div className="flex items-center gap-2">
                        <div className="relative w-[5.5rem] shrink-0">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={formData.seizureCount}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                seizureCount: e.target.value,
                              }))
                            }
                            className="w-full rounded-full border border-[#DDDDDD] bg-white px-3 py-1.5 text-[13px] text-[#756B75] placeholder:text-[#756B75] focus:border-[#63465E] focus:outline-none focus:ring-1 focus:ring-[#63465E]/20 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            placeholder="Anzahl"
                          />
                          {formData.seizureCount && formData.seizureCount !== "1" && (
                            <button
                              type="button"
                              onClick={() =>
                                setFormData((prev) => ({ ...prev, seizureCount: "1" }))
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded text-foreground-400 hover:text-foreground-600"
                              aria-label="Zurücksetzen"
                            >
                              <svg
                                className="h-4 w-4"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={1.5}
                                  d="M6 18L18 6M6 6l12 12"
                                />
                              </svg>
                            </button>
                          )}
                        </div>
                        {formData.seizureCount && parseInt(formData.seizureCount) >= 1 && (
                          <span
                            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-primary-50/60 text-primary-500"
                            title="Anzahl bestätigt"
                          >
                            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M5 13l4 4L19 7" />
                            </svg>
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </FormSection>

              <FormSection title="Behandlung">
              {/* Notfallmedikament eingenommen? */}
              <div className="space-y-[var(--spacing-xs)]">
                <FormFieldLabel>Notfallmedikament eingenommen?</FormFieldLabel>
                <div className="flex gap-[var(--spacing-s)]">
                  <label className="flex cursor-pointer items-center gap-[var(--spacing-2xs)]">
                    <input
                      type="radio"
                      name="emergencyMed"
                      value="ja"
                      checked={formData.emergencyMed === "ja"}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          emergencyMed: e.target.value,
                        }))
                      }
                      className="h-4 w-4 text-primary-600 focus:ring-primary-500"
                    />
                    <span className="text-[13px] text-[#302831]">Ja</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-[var(--spacing-2xs)]">
                    <input
                      type="radio"
                      name="emergencyMed"
                      value="nein"
                      checked={formData.emergencyMed === "nein"}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          emergencyMed: e.target.value,
                        }))
                      }
                      className="h-4 w-4 text-primary-600 focus:ring-primary-500"
                    />
                    <span className="text-[13px] text-[#302831]">Nein</span>
                  </label>
                </div>
                {formData.emergencyMed === "ja" && (
                  <div className="relative pt-[var(--spacing-xs)]">
                    <input
                      type="text"
                      value={formData.emergencyMedName}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          emergencyMedName: e.target.value,
                        }))
                      }
                      placeholder="Name des Notfallmedikaments"
                      className="w-full rounded-xl border border-[#DDDDDD] bg-white px-4 pr-10 py-2.5 text-body text-[#302831] placeholder:text-[#756B75] focus:border-[#63465E] focus:outline-none focus:ring-1 focus:ring-[#63465E]/20"
                    />
                    {formData.emergencyMedName && (
                      <button
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({ ...prev, emergencyMedName: "" }))
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded text-foreground-400 hover:text-foreground-600"
                        aria-label="Löschen"
                      >
                        <svg
                          className="h-4 w-4"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={1.5}
                            d="M6 18L18 6M6 6l12 12"
                          />
                        </svg>
                      </button>
                    )}
                  </div>
                )}
              </div>
              </FormSection>

              <button
                type="button"
                onClick={() => setShowMoreDetails((prev) => !prev)}
                className="flex w-full items-center justify-between rounded-xl bg-[#F8F6F8] px-4 py-3 text-left text-[13px] font-medium text-[#302831]"
                aria-expanded={showMoreDetails}
              >
                Weitere Angaben
                <span className="text-[#756B75]">{showMoreDetails ? "Weniger" : "Optional"}</span>
              </button>

              {showMoreDetails && (
              <FormSection title="Wie hast du den Anfall wahrgenommen?">
              {/* Hast du es vorher gespürt? */}
              <div className="space-y-[var(--spacing-xs)]">
                <FormFieldLabel>{t("Hast du es vorher gespürt?")}</FormFieldLabel>
                <div className="flex gap-[var(--spacing-s)]">
                  <label className="flex cursor-pointer items-center gap-[var(--spacing-2xs)]">
                    <input
                      type="radio"
                      name="feltBefore"
                      value="ja"
                      checked={formData.feltBefore === "ja"}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          feltBefore: e.target.value,
                        }))
                      }
                      className="h-4 w-4 text-primary-600 focus:ring-primary-500"
                    />
                    <span className="text-[13px] text-[#302831]">Ja</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-[var(--spacing-2xs)]">
                    <input
                      type="radio"
                      name="feltBefore"
                      value="nein"
                      checked={formData.feltBefore === "nein"}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          feltBefore: e.target.value,
                        }))
                      }
                      className="h-4 w-4 text-primary-600 focus:ring-primary-500"
                    />
                    <span className="text-[13px] text-[#302831]">Nein</span>
                  </label>
                </div>
              </div>

              {/* Wie ging es dir danach? */}
              <div className="space-y-[var(--spacing-xs)]">
                <FormFieldLabel>{t("Wie ging es dir danach?")}</FormFieldLabel>
                <ChoiceChips
                  options={afterEffectsChoices}
                  selected={Array.isArray(formData.afterEffects) ? formData.afterEffects : []}
                  onToggle={handleAfterEffectChange}
                  customLabels={customAfterEffectLabels}
                  onRemoveCustom={(option) => handleRemoveCustomOption("after_effect", option)}
                />
                <CustomOptionAdder
                  placeholder="Optional: eigene Angabe"
                  onAdd={(raw) => addCustomOptionToList("after_effect", raw)}
                />
              </div>

              {/* Mögliche Auslöser */}
              <div className="space-y-[var(--spacing-xs)]">
                <FormFieldLabel>Mögliche Auslöser</FormFieldLabel>
                <ChoiceChips
                  options={triggerChoices}
                  selected={Array.isArray(formData.triggers) ? formData.triggers : []}
                  onToggle={handleTriggerChange}
                  customLabels={customTriggerLabels}
                  onRemoveCustom={(option) => handleRemoveCustomOption("trigger", option)}
                />
                <CustomOptionAdder
                  placeholder="Optional: eigene Angabe"
                  onAdd={(raw) => addCustomOptionToList("trigger", raw)}
                />
              </div>
              </FormSection>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-[var(--spacing-s)] border-t border-background-200/40 mt-[var(--spacing-xs)]">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="rounded-full border border-[#DDDDDD] bg-white px-4 py-1.5 text-[13px] font-medium text-[#302831] transition hover:bg-[#EDE5EC]"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-full bg-[#63465E] px-4 py-1.5 text-[13px] font-medium text-white transition hover:bg-[#51394D] disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSaving ? "Wird gespeichert…" : "Speichern"}
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}
      </div>
      </div>
    </ProtectedRoute>
  );
}

