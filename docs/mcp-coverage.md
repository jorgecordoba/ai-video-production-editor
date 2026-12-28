# MCP-Abdeckung: Create, Edit, Review, Deliver

Stand 27.10.2026. Server „ai-video-studio“. Branch `feat/mcp-coverage` (Basis main `c29dd0e`) plus die Module der parallelen Sessions.

**Legende**
- ✅ vorhanden: lesbar und steuerbar per MCP
- ◐ teilweise: Abweichung steht in der Spalte „Hinweis“
- ✗ fehlt
- **$**: kostet Provider-Credits (Tool-Beschreibung beginnt mit „[COSTS CREDITS]“)
- **⌫**: löscht oder überschreibt Daten (Tool-Beschreibung beginnt mit „[DELETES]“)

„Vorher“ meint main `c29dd0e`. Dort waren alle hier gelisteten Seiten nur über `navigateWorkspace` öffenbar.

## So funktioniert es

- Jede Seite hat ein Modul `src/mcp/modules/<bereich>Tools.ts` mit Test. src/app/agentTools.ts lädt alle Module per `import.meta.glob` und veröffentlicht sie zusammen mit den alten Tools.
- **Projektdaten** wie Review lesen und schreiben die Tools direkt über `ctx.getState().extras` und `ctx.actions.setExtra`. Die Schlüssel stehen in `src/mcp/projectExtras.ts`. Dafür muss die Seite nicht offen sein.
- **Seitenzustand** wie Generierungs-Einstellungen, Referenzlisten oder Jobs: Die Seite meldet ihn per `useLivePage(ns, spec)` (`src/mcp/livePage.ts`) als Live-Commands `<ns>.get/.set/.action`. `createLivePageModule` (`src/mcp/livePageTools.ts`) macht daraus die Tools `<präfix>get_state`, `<präfix>set` und ein Tool je Button. Die Tools öffnen die Seite bei Bedarf und rufen denselben Handler wie der Button.
- **Gemeinsame Logik statt Kopie:** Für Review und Requests rufen Seite und Tool jetzt dieselbe Funktion auf: `services/reviewLogic.ts`.

## Navigation (`workspace_`)

| Funktion | Vorher | Nachher | Tool |
|---|---|---|---|
| Seite öffnen | ✅ | ✅ | `navigateWorkspace` (alt), `workspace_open` (prüft Modus und Rolle, nennt den Grund) |
| Seitenliste mit Gruppen, Verfügbarkeit und Tool-Präfixen | ✗ | ✅ | `workspace_list` |
| Tool-Index mit Kosten- und Lösch-Kennzeichen | ✗ | ✅ | `workspace_list_tools` |
| Oberflächen-Modus (Simple/Standard/Pro) | ✗ | ✅ | `workspace_set_ui_mode` (einige Seiten brauchen Standard oder Pro) |

## Create

### Images (IMAGE_GEN): `image_gen_`

| Funktion (Tab › Bedienelement) | Vorher | Nachher | Tool / Hinweis |
|---|---|---|---|
| Alle Einstellungen lesen (Prompt, Modell, Format, Größe, Presets, Kamera/Objektiv, LoRA, Relight, ComfyUI …), Kosten-Schätzung, Jobs, Ergebnisse, Verlauf, Kataloge | ✗ | ✅ | `image_gen_get_state` |
| Einstellungen setzen (über 60 Felder, validiert: Modell-, Format- und Größen-Enums) | ✗ | ✅ | `image_gen_set` |
| Generate › Create Image (52 Modelle + Auto, @Charakter-Tags, Referenzen) **$** | ✗ | ✅ | `image_gen_generate` (gibt die neuen Medien zurück) |
| Smart Model Router › Apply Route / Ziel-Chips | ✗ | ✅ | `image_gen_apply_smart_route` |
| Referenzbilder hinzufügen / entfernen / leeren ⌫ | ✗ | ✅ | `image_gen_add_reference`, `_remove_reference`, `_clear_references` |
| Moodboard hinzufügen / entfernen / leeren ⌫ | ✗ | ✅ | `image_gen_add_moodboard_image`, `_remove_moodboard_image`, `_clear_moodboard` |
| Library-Asset als Referenz, Moodboard-Bild oder Relight-/Photoreal-Quelle | ✗ | ✅ | `image_gen_use_library_asset` |
| Relight **$** | ✗ | ✅ | `image_gen_relight` |
| Photoreal-Check **$** | ✗ | ✅ | `image_gen_photoreal_check` |
| Director: Shots planen **$** / Shot übernehmen | ✗ | ✅ | `image_gen_director_plan`, `_director_apply_shot` |
| LoRA-Training starten **$** / Status | ✗ | ✅ | `image_gen_start_lora_training`, `_refresh_lora_training` |
| Verlauf: Einstellungen oder Prompt wiederverwenden | ✗ | ✅ | `image_gen_reuse_history`, `_reuse_prompt` |
| Jobs: erledigte Jobs leeren | ✗ | ✅ | `image_gen_clear_completed_jobs` |
| „Animate in Video Gen“ | ✗ | ✅ | `image_gen_animate_in_video_gen` |
| ComfyUI: Connect, Start, Stop ⌫, Status, Health, Logs laden/leeren ⌫ | ✗ | ✅ | `image_gen_comfy_*` |
| ComfyUI: Presets speichern/anwenden/löschen ⌫, Favoriten, Chain-Template, Schritte, Workflow-Export | ✗ | ✅ | `image_gen_comfy_*` (Workflow-JSON über `settings.comfyWorkflowJson`) |
| Download / Kopieren / Vorschau-Lightbox | – | ◐ | Ergebnis-URLs stehen in `get_state`; Download macht das Agent-Tool selbst |

### Video (VIDEO_GEN): `video_gen_`

| Funktion | Vorher | Nachher | Tool / Hinweis |
|---|---|---|---|
| Einstellungen lesen/setzen (Modell, Format, Dauer, Elements, LTX, P-Video, Seedance, PixVerse, Kling …) | ✗ | ✅ | `video_gen_get_state`, `video_gen_set` |
| Generate video (41 Modelle + Auto) **$** | ✗ | ✅ | `video_gen_generate` |
| Start-, End- und Motion-Frame aus URL, Datei oder Media-Bin | ✗ | ✅ | `video_gen_set_frame` |
| Audiospur | ✗ | ✅ | `video_gen_set_audio` |
| Storyboard- und Element-Referenzen hinzufügen/entfernen | ✗ | ✅ | `video_gen_add/remove_storyboard_reference`, `_add/remove_element_reference` |
| Burst Frame: Analyse **$** / Übernehmen | ✗ | ✅ | `video_gen_burst_analyze`, `video_gen_burst_apply` (Prompt ohne Seite: `burst_frame_build_prompt`) |
| Readiness-Checkliste, Kosten-Schätzung | ✗ | ✅ | in `video_gen_get_state` |

## Library (ASSET_LIBRARY): `media_`

| Funktion | Tool |
|---|---|
| Medien des Projekts auflisten | `media_list_project` |
| Dateien und Adressen importieren | `media_import` |
| Einzelbild eines Videos speichern | `media_save_frame` |

## Edit

### Timeline (EDIT): `timeline_`

| Funktion | Tool |
|---|---|
| Spuren und Clips lesen, Clip auswählen | `timeline_list_clips`, `timeline_select_clip` |
| Abspielposition, nächster / voriger Schnitt | `timeline_set_playhead`, `timeline_goto_edit_point` |
| Clip hinzufügen, verschieben, trimmen, teilen, löschen (auch mit Lücke schließen) | `timeline_add_clip`, `_move_clip`, `_trim_clip`, `_split_clip`, `_delete_clip` |
| Clip ein- / ausschalten, Lautstärke von Clip oder Spur, Spur hinzufügen (höchstens 3 + 3) | `timeline_clip_enable`, `timeline_set_volume`, `timeline_add_track` |
| Marker | `timeline_marker_list/_add/_update/_remove/_goto` |

### Upscale (UPSCALE): `upscale_`, `upscale_ai_`

Siehe D unten.

## Review

### Director (REVIEW): `review_`

| Funktion | Vorher | Nachher | Tool |
|---|---|---|---|
| Alles lesen: Bewertungen, Change Requests mit betroffenen Shots, Tasks, Markups, fehlende Assets, Namensvorlage, Vorschläge | ✗ | ✅ | `review_get` |
| Score/Notiz für Konzept, Shot, Video | ✗ | ✅ | `review_set_feedback` |
| Change Request anlegen (öffnet Tasks) | ✗ | ✅ | `review_add_change_request` |
| Change Request entfernen ⌫ (mit Tasks) | ✗ | ✅ | `review_remove_change_request` |
| Annotate (Markup speichern) / entfernen ⌫ / lesen | ✗ | ✅ | `review_set_annotation`, `review_remove_annotation`, `review_get_annotation_image` |
| Namensvorlage setzen (leer ⌫ entfernt sie) / Vorschau | ✗ | ✅ | `review_set_naming_template`, `review_preview_naming` |
| Filter-Chips, Lightbox | – | ◐ | reine Ansicht; `review_get` liefert alles ungefiltert |

### Requests (REQUESTS): `requests_`

| Funktion | Vorher | Nachher | Tool |
|---|---|---|---|
| Requests mit live gematchten Shots, Tasks, fehlenden Assets | ✗ | ✅ | `requests_list` |
| Task-Status | ✗ | ✅ | `requests_set_task_status` |
| Export JSON / PDF (druckbares HTML) | ✗ | ✅ | `requests_export` (gibt den Inhalt zurück, kein Download) |

## Deliver (EXPORT): `export_`

| Funktion | Tool |
|---|---|
| Einstellungen und Stand des Exports lesen, Einstellungen ändern | `export_get`, `export_settings_set` |
| Ganze Timeline als eine MP4, abbrechen | `export_film`, `export_cancel` |
| Datei für DaVinci Resolve (`.fcpxml`, `.otio`) in `deliver/` | `export_resolve_file` |

Den Projektordner auf dem anderen Rechner trägt nur der Mensch ein.

## Upscale: Ergänzungen (D)

| Bereich | Funktion | Vorher | Nachher | Tool(s) |
|---|---|---|---|---|
| D Upscale | Color Science (LTX ACES, Runway Ruby inkl. EXR/ProRes HDR) | ◐ (Engine ja, Format nein) | ✅ | `upscale_ai_set_color_science` (Lauf: `upscale_queue_add`) |
| D Upscale | Ausgabeordner, Eingabe per URL/Pfad/Library, FPS | ✗ | ✅ | `upscale_ai_set_output_folder`, `_add_input_url`, `_add_library_asset`, `_set_input_fps` |
| D Upscale | Eingabe/Job entfernen ⌫, Erledigte leeren ⌫, Job anzeigen, in den Bin, Ordner | ✗ | ✅ | `upscale_ai_remove_input`, `_job_remove`, `_clear_finished_jobs`, `_job_show`, `_job_add_to_bin`, `_job_open_folder` |

## Zählung

Stand vor dem Ausbau der Seiten Design, Nodes, Avatar, Analysis, Photo und Sound (#107) und der Edit-Panels (#108); die Zahlen unten zählen sie noch mit.

Gezählt sind die Zeilen der Tabellen oben (Navigation, Images, Video, Design, Nodes, Avatar, Analysis, Director, Requests). Eine Zeile fasst zusammengehörige Bedienelemente zusammen, zum Beispiel alle ComfyUI-Presets.

| | Vorher (main c29dd0e) | Nachher |
|---|---|---|
| Funktionsgruppen in Images, Video, Design, Nodes, Avatar, Analysis, Director, Requests, Navigation | 76 | 76 |
| ✅ voll per MCP | 1 (Seite öffnen) | 71 |
| ◐ teilweise | 3 (World, Deep-Analyse, Zielgruppe nur über Umwege) | 5 (nur Ansicht: Download, Pan/Zoom, Lightbox/Filter, Szene anspringen, Viewer) |
| ✗ fehlt | 68 | 0 |
| – reine Ansicht ohne Tool | 4 | – |
| MCP-Tools für diese Seiten | 2 (`navigateWorkspace`, `studioAgentNavigateWorkspace`) | 109 neue in 10 Modulen, davon 86 schreibend, 16 kostenpflichtig, 14 löschend |

**Restlücken A–F:** 33 Funktionsgruppen. Vorher waren davon 0 voll und 7 teilweise abgedeckt. Nachher sind 31 voll abgedeckt, Lookbook bleibt teilweise (nur lesend) und Smart Fill ist in der App nicht erreichbar. Dafür gibt es 112 neue Tools in 9 Modulen, davon 95 schreibend, 22 kostenpflichtig (alle mit `confirm`) und 8 löschend.

**Gesamt neu:** 221 MCP-Tools (109 + 112).

## Tests

- **Unit/MCP-Tests:** Je Modul ein Test über `createMcpHarness`, also über die echte Brücke `registerStudioTools`. Kostenpflichtige Provider sind dabei durch Fakes ersetzt (`createServiceLoader().override`). Abgedeckt sind Veröffentlichung, Schema, Kosten- und Lösch-Kennzeichen, Lesen und Schreiben, Fehlerfälle (fehlende Eingaben kosten nichts) sowie das Öffnen von Seiten.
- **End-to-End in der echten React-App (damals noch in der Desktop-App, `window.electron` gibt es nicht mehr):** Dev-Server des Worktrees, Test-Brücke an `window.electron.studioTools`, also dieselbe Schnittstelle, die der MCP-Server per IPC nutzt.
  - 177 Tools veröffentlicht: 68 alte und 109 neue.
  - Review, Requests, Design, Bilder, Video, Nodes, Avatar, World und Analysis gegen den echten Zustand aufgerufen.
  - In der Oberfläche sichtbar geprüft: Requests-Seite mit MCP-Request und -Status, Design-Canvas mit MCP-Ebenen.
  - Ohne API-Keys melden alle kostenpflichtigen Tools den Fehler der Seite. Es wird nichts abgerechnet.
- Dabei gefunden und behoben:
  - Tool-Aufrufe lasen den Zustand vor dem letzten Render. Jetzt wartet jeder Modul-Aufruf einen Frame ab.
  - Design-Template plus Ebene überschrieben sich gegenseitig. Design nutzt jetzt das Live-Page-Protokoll mit Commit-Warten.
  - Gesperrte Seiten im Einsteiger-Modus werden jetzt klar gemeldet.
