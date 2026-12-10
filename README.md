<div align="center">
  <img src="build/icon.png" width="72" height="72" alt="NetPulse" />
  <h1>NetPulse</h1>
  <p>Windows-Desktop-App für WLAN-Analyse, Live-Speedtests, Spektrum-Scans und Router-Optimierung.</p>

[![Latest Release](https://img.shields.io/github/v/release/BySeifert/netpulse?style=flat-square&color=38bdf8&label=Release)](https://github.com/BySeifert/netpulse/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/BySeifert/netpulse/total?style=flat-square&color=10b981&label=Downloads&cacheSeconds=300)](https://github.com/BySeifert/netpulse/releases)
![Windows 10 / 11 x64](https://img.shields.io/badge/Windows-10%20%2F%2011%20(x64)-0284c7?style=flat-square)
[![MIT License](https://img.shields.io/badge/License-MIT-64748b?style=flat-square)](LICENSE)

[![Download Windows Installer](https://img.shields.io/badge/Download-Windows%20Installer%20(.exe)-0284c7?style=for-the-badge)](https://github.com/BySeifert/netpulse/releases/latest/download/NetPulse-Setup.exe)
[![Download Portable](https://img.shields.io/badge/Download-Portable%20(.exe)-1e293b?style=for-the-badge)](https://github.com/BySeifert/netpulse/releases/latest/download/NetPulse-Portable.exe)

</div>

---

## Download

| Variante | Direkt-Download | Beschreibung |
| :--- | :--- | :--- |
| **Windows Installer** *(empfohlen)* | [NetPulse-Setup.exe](https://github.com/BySeifert/netpulse/releases/latest/download/NetPulse-Setup.exe) | Klassische Installation mit Startmenü-/Desktop-Verknüpfung und automatischen Updates über GitHub Releases. |
| **Portable** | [NetPulse-Portable.exe](https://github.com/BySeifert/netpulse/releases/latest/download/NetPulse-Portable.exe) | Direkt ausführbare Einzeldatei ohne Installation. |

Alle Releases und Changelogs findest du unter [Releases](https://github.com/BySeifert/netpulse/releases).

> [!NOTE]
> Da NetPulse kostenlos und ohne kostenpflichtiges Code-Signing-Zertifikat veröffentlicht wird, kann Windows SmartScreen beim ersten Start eine Warnung anzeigen. Klicke dort auf **Weitere Informationen → Trotzdem ausführen**.

---

<img width="1391" height="965" alt="image" src="https://github.com/user-attachments/assets/0cd9c0f1-c960-4ba4-b3ec-1adf4945bd99" />

## Funktionsumfang

- **Normal- & Profi-Modus (`Ctrl+M`):**
  - **Normal:** Ruhige Übersicht mit Verbindungs-Ampel, Alltags-Einordnung (4K-Streaming, Video-Calls, Downloads), Speedtest und 3-Schritte-Router-Hilfe.
  - **Profi:** Vollständige WLAN-Telemetrie (RSSI, PHY Rx/Tx-Rate, Kanalbreite, DFS/EU-Sendeleistung, BSSID), Live-Signalverlauf, Spektrum-Analyse und Audit-/Rollback-Manager.
- **Multi-Stream Speedtest mit Echtzeit-Kurve:**
  - Automatische Auswahl des schnellsten erreichbaren europäischen Test-Servers (mit automatischem Fallback).
  - Parallele Multi-Stream-Messung (4–6 Verbindungen) für Download und Upload inkl. Idle-Ping, Jitter, Loaded-Ping (Bufferbloat), `Min / Ø / Max` und Vorher-/Nachher-Referenzvergleich.
- **2,4- & 5-GHz-Spektrum-Analyse:**
  - Scannt umliegende Funknetze über die Windows-WLAN-Schnittstelle, bewertet die Kanalbelegung und zeigt freie Kanäle.
- **Automatische Router-Erkennung:**
  - Erkennt Gateway-IP, Hersteller und Router-Weboberfläche (z. B. FRITZ!Box, Vodafone Station, Speedport, UniFi, TP-Link, ASUS, OpenWrt) mit 1-Klick-Direktstart im Browser.
- **Audit & Rollback-Manager:**
  - Dokumentiert Router-Änderungen (Vorher/Nachher) samt Experiment-Verlauf, damit Änderungen bei Bedarf schnell rückgängig gemacht werden können.
- **100 % lokal:**
  - Alle Messungen und Einstellungen werden lokal unter `%APPDATA%\NetPulse\data\netpulse.db` gespeichert. Keine Konten, kein Tracking, keine Cloud.

---

<details>
<summary><strong>Tastatur-Shortcuts</strong></summary>

| Shortcut | Aktion |
| :--- | :--- |
| `Ctrl+M` | Zwischen Normal- und Profi-Modus wechseln |
| `1` – `4` | Zwischen den Ansichten wechseln |
| `S` | Speedtest-Ansicht öffnen |
| `O` | Router-Oberfläche im Standardbrowser öffnen |
| `R` | Systemdaten aktualisieren |
| `T` | Dark / Light Theme umschalten |
| `?` | Shortcut-Übersicht anzeigen |

</details>

<details>
<summary><strong>Aus dem Quellcode bauen</strong></summary>

Voraussetzungen: Windows 10/11 (x64) und Node.js 22+.

```powershell
# Abhängigkeiten installieren
npm install
npm --prefix client install

# Typecheck & Build
npm run typecheck
npm run build

# Lokal als Desktop-App starten
npm run start:desktop

# Windows Installer & Portable bauen (Output: release/)
npm run package:win
```

</details>

---

## Feedback & Probleme

Fehler, Verbesserungsvorschläge oder Fragen gerne direkt über [GitHub Issues](https://github.com/BySeifert/netpulse/issues) melden.
