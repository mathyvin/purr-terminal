'use strict';
/* Visible texts of new parts, each key in English and German. The language is fixed to German for now, there is no switch yet.
   {name} marks a value that is filled in. Older parts of the interface still have their texts in place. */
const TEXT_LANGUAGE = 'de';
const TEXTS = {
  'tips.name': { en: 'Tips for prompts and skills', de: 'Tipps zu Prompts und Skills' },
  'tips.heading': { en: 'Tips', de: 'Tipps' },
  'tips.writer': { en: 'Who writes the tips', de: 'Schreibt die Tipps' },
  'tips.none': { en: 'No tip yet. It comes when a task is finished.', de: 'Noch kein Tipp. Er kommt, wenn ein Auftrag fertig ist.' },
  'tips.count.one': { en: '{n} tip', de: '{n} Tipp' }, 'tips.count.many': { en: '{n} tips', de: '{n} Tipps' },
  'tips.say.one.pane': { en: 'I have an idea for {name}.', de: 'Ich hätte eine Idee für {name}.' }, 'tips.say.one': { en: 'I have an idea.', de: 'Ich hätte eine Idee.' }, 'tips.say.many': { en: 'I have {n} ideas.', de: 'Ich hätte {n} Ideen.' },
  'tips.notInstalled': { en: '{name} is not installed', de: '{name} ist nicht installiert' }, 'tips.notInstalled.short': { en: 'not installed', de: 'nicht installiert' },
  'tips.question': { en: 'Who writes the tips?', de: 'Wer schreibt die Tipps?' }, 'tips.uses': { en: 'uses your {name} limit', de: 'nutzt dein {name}-Limit' },
  'tips.fine': { en: 'What you write to Claude yourself is read, and the names and short descriptions of your skills. Your code and the output are not. For a tip, your request goes to the provider you chose; keys and passwords that are recognized are removed first.', de: 'Gelesen wird, was du selbst an Claude schreibst, und die Namen und Kurzbeschreibungen deiner Skills. Dein Code und die Ausgaben nicht. Für einen Tipp geht dein Auftrag an den gewählten Anbieter, erkannte Schlüssel und Passwörter werden vorher entfernt.' },
  'tips.cancel': { en: 'Cancel', de: 'Abbrechen' }, 'tips.close': { en: 'Close', de: 'Schließen' }, 'tips.question.aria': { en: 'Switch tips on', de: 'Tipps einschalten' },
  'tips.copied': { en: 'Copied', de: 'Kopiert' }, 'tips.noTask': { en: 'There is no task in this window yet', de: 'In diesem Fenster gibt es noch keinen Auftrag' }, 'tips.running': { en: 'A call is already running', de: 'Es läuft schon ein Aufruf' },
  'tips.bad': { en: 'The answer was not usable, try again', de: 'Die Antwort war nicht brauchbar, versuch es nochmal' },
  'tips.usage.one': { en: 'Today {n} call via {name}', de: 'Heute {n} Aufruf über {name}' }, 'tips.usage.many': { en: 'Today {n} calls via {name}', de: 'Heute {n} Aufrufe über {name}' },
  'tips.pause': { en: 'Paused until {time}: {reason}', de: 'Pause bis {time}: {reason}' },
  'tips.pause.limit': { en: 'limit reached', de: 'Limit erreicht' }, 'tips.pause.login': { en: 'not logged in', de: 'nicht angemeldet' }, 'tips.pause.timeout': { en: 'no answer', de: 'keine Antwort' },
  'tips.pause.notfound': { en: '{name} not found', de: '{name} nicht gefunden' }, 'tips.pause.error': { en: 'the call failed', de: 'der Aufruf ist fehlgeschlagen' },
  'tips.limitHold': { en: 'Your limit is almost used up, calls only on click', de: 'Dein Limit ist fast aufgebraucht, Aufrufe nur auf Klick' }, 'tips.good': { en: 'The task was fine as it was', de: 'Der Auftrag war gut so' },
  'tips.older': { en: 'older', de: 'älter' },
  'tips.copy': { en: 'Copy', de: 'Kopieren' }, 'tips.copyCall': { en: 'Copy call', de: 'Aufruf kopieren' }, 'tips.mute': { en: 'Do not suggest again', de: 'Nicht mehr vorschlagen' }, 'tips.dismiss': { en: 'Hide', de: 'Ausblenden' },
  'tips.draft': { en: 'Write draft', de: 'Entwurf schreiben' }, 'tips.drafting': { en: 'Being written', de: 'Wird geschrieben' }, 'tips.draftRetry': { en: 'Try again', de: 'Nochmal versuchen' }, 'tips.draftFailed': { en: 'The draft could not be written.', de: 'Der Entwurf ließ sich nicht schreiben.' },
  'tips.analyze': { en: 'Look at last task', de: 'Letzten Auftrag ansehen' }, 'tips.analyzing': { en: 'Being checked', de: 'Wird geprüft' },
  'tip.context.title': { en: 'The context is almost full', de: 'Der Kontext ist fast voll' }, 'tip.context.sentence': { en: 'The context is {pct} % full. Save the state, then run /compact.', de: 'Der Kontext ist zu {pct} % belegt. Sichere den Stand und starte dann /compact.' },
  'tip.corrections.title': { en: 'Show an example of how it should look', de: 'Zeig ein Beispiel, wie es aussehen soll' }, 'tip.corrections.sentence': { en: 'You corrected briefly three times in a row. An example of the wanted result often saves the next round.', de: 'Du hast dreimal hintereinander kurz korrigiert. Ein Beispiel für das gewünschte Ergebnis spart oft die nächste Runde.' },
  'tip.short.title': { en: 'Name the goal right away', de: 'Nenne gleich das Ziel' }, 'tip.short.sentence': { en: 'Your first task is very short. With a goal and a result Claude understands faster what you want.', de: 'Dein erster Auftrag ist sehr kurz. Mit Ziel und Ergebnis versteht Claude schneller, was du willst.' },
  'tip.many.title': { en: 'Split the task up', de: 'Teile den Auftrag auf' }, 'tip.many.sentence': { en: 'This task holds very many topics at once. One after the other, each works better.', de: 'Dieser Auftrag enthält sehr viele Themen auf einmal. Einzeln und der Reihe nach gelingt jedes besser.' },
  'tip.newskill.title': { en: 'This could become a skill', de: 'Daraus könnte ein Skill werden' }, 'tip.newskill.sentence': { en: 'You explained this three times in a similar way. This could become a skill.', de: 'Das hast du dreimal ähnlich erklärt. Daraus könnte ein Skill werden.' },
  'tip.skill.title': { en: 'There is already a skill for this: {name}', de: 'Dafür gibt es schon einen Skill: {name}' }
};
/* The text for a key in the current language, with {name} style values filled in */
function tx(key, values = {}) { const e = TEXTS[key]; if (!e) return key; return (e[TEXT_LANGUAGE] ?? e.en).replace(/\{(\w+)\}/g, (m, k) => values[k] ?? m); }
