/**
 * Rollenbasierte Texte: Patient vs. Angehöriger (Beobachterperspektive)
 *
 * Schlüssel = Patienten-Text (Original, bleibt unverändert für role === 'patient')
 * Wert     = Angehörigen-Text (Beobachterperspektive für role === 'relative')
 *
 * Nur Texte, die sich tatsächlich zwischen den Rollen unterscheiden, sind hier
 * aufgeführt. Einträge mit identischem Wert gehören NICHT in diese Map.
 */

export const caregiverTexts: Readonly<Record<string, string>> = {
  // ─── Navigation ───────────────────────────────────────────────────────────
  "Wie geht es dir?": "Wie geht es der Person?",
  "Wie geht es dir heute?": "Wie geht es der Person heute?",

  // ─── Befinden-Seite ───────────────────────────────────────────────────────
  "Erfasse dein Befinden täglich. Detaillierte Werte und Muster findest du in der Analyse.":
    "Erfassen Sie das Befinden täglich. Werte und Muster finden Sie in der Analyse.",
  "Deine häufigsten Beschwerden": "Häufigste Beschwerden",
  "Eigene Symptome": "Weitere Symptome",
  "Eigenes Symptom hinzugefügt": "Symptom hinzugefügt",
  "Eigenes Symptom entfernt": "Symptom entfernt",
  "Bitte gib einen Namen ein": "Bitte geben Sie einen Namen ein",
  "Danke, dass du das festhältst.": "Danke, dass Sie das festhalten.",
  "Warum? (wenn du möchtest)": "Warum? (wenn Sie möchten)",
  "Wie möchtest du das bewerten?": "Wie möchten Sie das bewerten?",
  "Ein kurzer Check-in hilft dir, Muster zu erkennen.": "Ein kurzer Check-in hilft, Muster zu erkennen.",
  "Symptome, die du regelmäßig erfasst.": "Symptome, die regelmäßig erfasst werden.",

  // ─── Tagebuch-Seite ───────────────────────────────────────────────────────
  "Wähle, was du festhalten möchtest – Anfälle oder freie Gedanken.":
    "Wählen Sie, was Sie festhalten möchten – Anfälle oder freie Gedanken.",
  "Eigene Gedanken frei festhalten – ohne Vorgaben.":
    "Gedanken frei festhalten – ohne Vorgaben.",
  "Schreib einfach, was dir durch den Kopf geht.":
    "Schreiben Sie einfach, was Ihnen durch den Kopf geht.",
  "Deine Gedanken": "Gedanken",
  "Bitte schreibe etwas, bevor du speicherst.":
    "Bitte schreiben Sie etwas, bevor Sie speichern.",
  "Wähle einen Tag aus dem Kalender aus, um Anfälle einzutragen oder bereits erfasste Anfälle anzuzeigen.":
    "Wählen Sie einen Tag aus, um Anfälle einzutragen oder anzuzeigen.",
  "Tippe auf einen Tag, um einen Anfall einzutragen.":
    "Tippen Sie auf einen Tag, um einen Anfall einzutragen.",
  "Hast du es vorher gespürt?": "Hat die Person es vorher gespürt?",
  "Wie ging es dir danach?": "Wie ging es der Person danach?",
  "Bitte wähle einen Anfallstyp aus der Liste oder gib einen eigenen Typ ein.":
    "Bitte wählen Sie einen Anfallstyp aus oder geben Sie einen eigenen ein.",
  "Nutze dieses Feld, wenn dein Anfallstyp nicht in der Liste steht.":
    "Nutzen Sie dieses Feld, wenn der Anfallstyp nicht in der Liste steht.",

  // ─── Verlauf / Analyse-Seite ──────────────────────────────────────────────
  "Mögliche Zusammenhänge zwischen Anfällen und deinem Befinden erkennen":
    "Mögliche Zusammenhänge zwischen Anfällen und dem Befinden erkennen",
  "Vergleiche Anfälle mit:": "Anfälle vergleichen mit:",
  "Mit Befinden vergleichen": "Mit dem Befinden vergleichen",
  "Was zeigen deine Einträge?": "Was zeigen die Einträge?",
  "Muster in deinen selbst erfassten Daten — übersichtlich dargestellt.":
    "Muster in den selbst erfassten Daten — übersichtlich dargestellt.",
  "Wann gab es Anfälle?": "Wann gab es Anfälle?",
  "Tippe auf ein Befinden, um es mit den Anfällen zu vergleichen.":
    "Wählen Sie ein Befinden, um es mit den Anfällen zu vergleichen.",
  "Die Darstellung beschreibt ausschließlich deine selbst erfassten Angaben.":
    "Die Darstellung beschreibt ausschließlich die selbst erfassten Angaben.",

  // ─── Profil-Seite ─────────────────────────────────────────────────────────
  "Mein Profil": "Profil der betreuten Person",

  // ─── Einstellungen-Seite ──────────────────────────────────────────────────
  "Exportieren Sie alle Ihre Daten (Profil, Anfallstagebuch, Gedankentagebuch, Befinden) als PDF-Dokument. Ideal für Arztbesuche oder zur persönlichen Sicherung.":
    "Exportieren Sie alle Daten (Profil, Anfallstagebuch, Gedankentagebuch, Befinden) als PDF-Dokument. Ideal für Arztbesuche oder zur Sicherung.",
  "Regelmässige Erinnerung, Ihr Befinden zu dokumentieren":
    "Regelmässige Erinnerung, das Befinden zu dokumentieren",
};
