# N2 / N1 listening completion

Original N2 and N1 listening comprehension banks are in `app/data/placement/listening_n2.json` and `listening_n1.json`, six questions per level. Each item has an original Japanese passage, a comprehension prompt and four distinct options. N2 covers instructions, schedules and conditions; N1 covers the speaker's position, inference and qualified conclusions. These remain uncalibrated pilot content.

`import_authored_listening` requires valid cached PCM WAV audio before publishing each question. It checks actual duration and media containment. Without a cache it skips the item; it never enables a level by ignoring listening. With `--generate-audio`, it uses the existing local VOICEVOX provider to synthesize the exact passage. Private transcripts remain on stimuli; public attempt snapshots contain the prompt, choices and authenticated media URL. Identical re-imports add no versions; changed content creates new versions.

From backend, with VOICEVOX running:

```powershell
.\venv\Scripts\python.exe scripts/import_placement_questions.py --pilot --generate-audio
```

Once the generated audio is present, normal `--pilot` import works without a running TTS engine. Audio lives under the configured listening media directory, which is ignored by Git; deploy or regenerate these assets alongside the database import.

Validation: 44 backend placement tests pass, including real written banks, generated WAV fixtures, both advanced confirmation exams, authenticated audio delivery, hidden transcripts and reference-only results. Browser listening playback and expert linguistic calibration are not claimed by these checks.

Local verification after generation: N2 has six valid nonempty PCM WAV clips (89.8 seconds total); N1 has six (118.1 seconds total). Twelve question versions were imported. Runtime bank availability reports N5, N4, N3, N2 and N1 all available with no missing skills. Re-import without TTS adds zero versions. Frontend placement tests: 13 pass; locale check passes. Existing adaptive attempts retain their original level ceiling; start a new attempt to assess newly available levels.
