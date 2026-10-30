# Mochi Pet 🍡 — System Architecture & Design

This document details the architectural layout, process lifecycle, rendering engines, and state management of **Mochi Pet**.

---

## 1. High-Level Process Architecture

```mermaid
flowchart TD
    subgraph Host OS (macOS / Windows)
        Cursor["Global Mouse Cursor (device_query)"]
        Screen["Screen Display (screencapture)"]
        Mic["Microphone Audio Stream"]
        AudioOut["Audio Output Devices"]
        Tray["System Tray / Menu Bar"]
        Hotkeys["Global Hotkeys (Cmd+Shift+P)"]
    end

    subgraph Tauri v2 Rust Backend
        MainRS["src-tauri/src/main.rs"]
        IdleWatcher["Idle Watcher Thread (120s threshold)"]
        IPCRouter["Tauri Command IPC Router"]
        NativeTTS["macOS say / afplay & edge-tts"]
        WebEngine["Native Web Scraper & Search Engine"]
        ScreenCap["Screen Capture Subsystem"]
    end

    subgraph Webview Frontend (Svelte 4 + TypeScript)
        AppSvelte["src/App.svelte (Coordinator)"]
        
        subgraph Renderers
            Pet2D["PetCanvas.svelte (2D SVG Dumpling)"]
            Sprite25D["AnimeGirlCanvas.svelte (2.5D Sprite)"]
            VRM3D["Vrm3DCanvas.svelte (Three.js VRM 1.0)"]
        end

        subgraph Stores & State Engines
            ProfileStore["profileStore (Settings & Avatars)"]
            MoodStore["moodStore (Hunger/Energy/Affection)"]
            FocusStore["focusStore (Pomodoro State Machine)"]
            GamificationStore["gamificationStore (EXP/Coins/Streaks)"]
            NotesTasksStore["notesStore & tasksStore"]
        end

        subgraph Audio & Vision Loop
            VAD["Silero VAD (ONNX WASM)"]
            ASR["Web Speech API (Apple Dictation)"]
            VisionBackend["queryVisionBackend (LM Studio / OpenAI)"]
        end
    end

    subgraph Local / Remote AI
        LMStudio["LM Studio (http://localhost:1234/v1)"]
        OpenAIAPI["OpenAI / Cloud LLM Endpoints"]
    end

    Cursor -->|Device Query| MainRS
    Screen -->|screencapture| ScreenCap
    Hotkeys -->|Global Shortcut Plugin| MainRS
    Tray -->|Tray Event| MainRS

    MainRS --> IPCRouter
    ScreenCap --> IPCRouter
    WebEngine --> IPCRouter
    NativeTTS --> AudioOut

    IPCRouter <-->|Tauri IPC invoke| AppSvelte

    AppSvelte --> VRM3D
    AppSvelte --> Pet2D
    AppSvelte --> Sprite25D

    Mic --> VAD
    Mic --> ASR
    ASR --> AppSvelte

    AppSvelte <--> IPCRouter <--> LMStudio
    AppSvelte <--> IPCRouter <--> OpenAIAPI
```

---

## 2. Desktop Window & Process Model

The companion window is configured via `src-tauri/tauri.conf.json` with the following characteristics:
- **Geometry**: Fixed at `360x520` logical pixels, anchored to the bottom-right corner of the primary display.
- **Frameless & Transparent**: `decorations: false`, `transparent: true`, and `shadow: false` enable the companion to float seamlessly over code editors and browser windows.
- **Always on Top**: `alwaysOnTop: true` and `skipTaskbar: true` keep the window lightweight and omnipresent without cluttering the OS taskbar.
- **Draggability**: The top header and avatar bounds support window dragging via `data-tauri-drag-region`, while interactive buttons and inputs specify `-webkit-app-region: no-drag` for click responsiveness in WebKit.

---

## 3. 3D VRM 1.0 Rendering Pipeline

The 3D companion canvas (`src/Vrm3DCanvas.svelte`) uses **Three.js** (`r180`) and **`@pixiv/three-vrm`** (`v3.5.5`).

### A. Avatar Models
- **`public/models/mina.vrm`**: Stylized anime companion model with custom spring-bone physics and hair dynamics.
- **`public/models/qiqi.vrm`**: Detailed VRM 1.0 humanoid avatar with optimized PBR and MToon shaders.

### B. Procedural Gaze & Cursor Tracking
1. The Rust backend polls the global desktop cursor via `device_query` and calculates coordinates relative to the window (`get_cursor_relative`).
2. The animator computes yaw and pitch rotation matrices for the `head`, `neck`, and `spine` humanoid bones.
3. Eye gaze target vectors follow the normalized coordinates with smooth spherical interpolation (slerp).

### C. Procedural Visemes & Lip-Sync
During speech playback, procedural viseme blendshapes are blended in real time:
- `aa`, `ih`, `ou`, `ee`, `oh` morph targets modulate based on audio energy and rhythm.
- Natural blinks occur autonomously with randomized 3-to-6 second intervals.

### D. 3D Wardrobe & Dynamic Bone Attachment (`src/lib/vrm/wardrobe.ts`)
Accessories are procedural Three.js groups attached directly to the VRM humanoid rig:
| Accessory | Humanoid Target Bone | Geometry & Materials |
|---|---|---|
| **👓 Study Glasses** | `head` | Torus wire rims, physical transmission glass lenses |
| **🐱 Neko Cat Ears** | `head` | Pastel dual-tone cones with soft inner fluff |
| **👑 Mini Gold Crown** | `head` | Floating metallic cylinder with 5 pointed peaks |
| **☕ Warm Coffee Mug** | `rightHand` | Ceramic cylinder with handle and steaming coffee surface |
| **🎧 DJ Headphones** | `head` | Metallic headband with cushioned ear cups |
| **🌸 Sakura Hairpin** | `head` | 5-petal blossom mesh with golden stamen center |

---

## 4. State Management & Persistence

All persistent user data is stored in the browser `localStorage` and managed via Svelte reactive stores:

| Store Name | File | Persistent Key | Managed Data |
|---|---|---|---|
| `profileStore` | `src/lib/profile.ts` | `mochi_profile_v1` | Companion name, user name, selected avatar, voice preferences |
| `mood` | `src/lib/mood.ts` | `mochi_mood_v1` | Hunger (0-100), Energy (0-100), Affection (0-100) |
| `gamificationStore` | `src/lib/gamification.ts` | `mochi_gamification_v1` | EXP, Level (1-100), Mochi Coins (`🪙`), streaks, equipped accessories |
| `focusStore` | `src/lib/focus.ts` | `mochi_focus_v1` | Pomodoro session status, remaining seconds, focus task |
| `moodTrackerStore` | `src/lib/moodTracker.ts` | `mochi_mood_tracker_v1` | End-of-work mood logs, daily reflection notes |
| `notesStore` / `tasksStore` | `src/lib/assistant.ts` | `mochi_notes_v1` / `mochi_tasks_v1` | Quick notes, ideas, to-do lists, completion states |

---

## 5. Gamification & RPG Mechanics

### Level & EXP Curve
- Base EXP required per level follows the formula:
  $$\text{Level}(E) = \max\left(1, \left\lfloor \frac{\sqrt{E}}{6} \right\rfloor + 1\right)$$
- Max level: **Level 100** (*👑 Productivity Legend*).

### Reward Actions
- **Complete To-Do Task**: `+25 EXP`, `+5 Coins`
- **Log Water / Hydration**: `+10 EXP`, `+2 Coins`
- **Log Posture Stretch**: `+10 EXP`, `+2 Coins`
- **Complete 25m Focus Sprint**: `+50 EXP`, `+15 Coins`, `+10 Affection`
- **Daily Reflection Check-in**: `+20 EXP`, `+5 Coins`, increments daily streak (🔥).
