# AB Studienverwaltung

Der Pages-Build legt die Verwaltung unter /ab/admin/ ab. Er übernimmt die öffentliche Supabase-Konfiguration der Flutter-App. Niemals einen Service- oder Secret-Key eintragen.

## Einrichtung

1. Zunächst auf einer Testinstanz die v2-Migration und den Seed einspielen. Bei vorhandener v2 nur supabase/migrations/004_admin.sql einmal als Datenbankbesitzer ausführen. Die Migration ändert keine Durchläufe. Vor dem Produktionseinsatz Backup prüfen.
2. In Supabase Auth E-Mail mit Passwort sowie TOTP aktivieren. Anonyme Anmeldung für Flutter beibehalten. Persönliche Teamkonten über Supabase Auth einrichten. Identität und UUID vor der Freigabe prüfen. Bei der Erstanmeldung TOTP gemeinsam einrichten, damit niemand mit einem gestohlenen Passwort den ersten Faktor selbst registriert.
3. Im SQL Editor die UUID ersetzen und die passende Rolle zuweisen.

```sql
insert into study_private.staff(uid,permission)
values ('UUID-DES-TEAMKONTOS','admin')
on conflict(uid) do update set permission=excluded.permission;
-- Zum Entziehen
-- delete from study_private.staff where uid='UUID-DES-TEAMKONTOS';
```

Die Rolle research erhält Auswertungen und Exporte. admin darf zusätzlich veröffentlichen. Die Kontoverwaltung bleibt bei Supabase. Für beide Rollen prüft die Datenbank bei jedem Aufruf die Freigabe, nicht anonyme Anmeldung und AAL2. Bei Geräteverlust zuerst die Freigabe entfernen und die Identität vor einem MFA-Reset prüfen.

4. Im Verzeichnis admin mit Node 24 `npm ci --ignore-scripts`, `npm test` und `npm run build` ausführen. Der Build gehört nach dem Flutter-Build. Nach dem Merge veröffentlicht der bestehende Pages-Workflow die Seite. Im Testsystem vor Freigabe beide Rollen, TOTP, Abmeldung, Veröffentlichung und einen vollständigen Flutter-Durchlauf prüfen.

## Betrieb und Datenschutz

Die Sitzung bleibt im Arbeitsspeicher. Nach 15 Minuten ohne Klick oder Tastendruck wird die Seite neu geladen. Entwürfe sind flüchtig. Neue Versionen gelten für neu gestartete Durchläufe. Veröffentlichungen werden mit Teamkonto und Zeitpunkt in study_private.publications protokolliert.

Die Auswertung zählt Starts im gewählten UTC-Zeitraum. Offene Durchläufe können später abgeschlossen werden. Die Balken beziehen sich auf abgeschlossene Durchläufe. Mehrfachteilnahmen sind möglich. CSV und XLSX enthalten aggregierte Zahlen, keine Einzelzeilen pro Durchlauf.

Die v2-Tabellen study_runs und study_events speichern verknüpfbare Auth-IDs und genaue Zeiten. Auch study_private.requests und Infrastrukturprotokolle bei Supabase und GitHub gehören in die Datenschutzprüfung. Vollständige Anonymität ist damit nicht belegt. Kleine Gruppen und eng gewählte Zeiträume können Rückschlüsse ermöglichen. Vor Erhebung Identifikatoren, Aufbewahrung, Freitexte, Berechtigungen und Mindestgruppengrößen mit der Studienleitung klären. Keine ungeprüfte Weitergabe der Exporte.
