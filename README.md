# Mochi Pet 🍡 — Desktop Companion & AI Assistant

[![Tauri v2](https://img.shields.io/badge/Tauri-v2-blue?logo=tauri)](https://tauri.app/)
[![Svelte 4](https://img.shields.io/badge/Svelte-4-orange?logo=svelte)](https://svelte.dev/)
[![Rust](https://img.shields.io/badge/Rust-1.75+-black?logo=rust)](https://www.rust-lang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-r180-black?logo=three.js)](https://threejs.org/)
[![LM Studio](https://img.shields.io/badge/LM%20Studio-Local%20AI-purple)](https://lmstudio.ai/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

An always-on-top floating desktop AI companion and Tamagotchi productivity assistant built with **Tauri v2**, **Rust**, **Svelte 4**, **Three.js VRM 1.0**, and **Local AI / Voice pipelines**.

Mochi lives borderless and transparent on your desktop, pops up when you're idle, tracks your cursor gaze across the display, listens with on-device speech recognition and Silero VAD, inspects your screen visually on demand, and speaks with low-latency neural TTS.

---

## ✨ Features

### 🐾 1. Interactive 2D, 2.5D & 3D Companion Avatars
- **Playable Characters & Drag-and-Drop .VRM Loading**:
  - **🍡 Mochi**: Classic squishy 2D interactive SVG Tamagotchi dumpling.
  - **👧 Anime Girl**: 2.5D layered animated sprite puppet.
  - **🌸 Mina 3D**: Full VRM 1.0 3D anime model with spring-bone hair physics and soft lighting.
  - **❄️ Qiqi 3D**: Rich VRM 1.0 humanoid companion with optimized PBR/MToon shaders.
  - **📁 Custom .VRM Models**: Drag & drop any `.vrm` or `.glb` avatar file directly onto Mochi to load your own custom 3D companion model on the fly!
- **Procedural Cursor Gaze**: Eyes, head, neck, and spine smoothly track your mouse cursor anywhere on your monitor (via native Rust OS cursor tracking).
- **Viseme Lip-Sync**: Realistic procedural mouth morphs (`aa`, `ih`, `ou`, `ee`, `oh`) synced to audio playback.
- **Expressive Gestures**: `wave`, `eat`, `headpat`, `poke`, `stretch`, `lookAround`, `turn`, `twirl`, `nod`, plus **`knock`** (screen knock), **`shy`** (blush), **`cheer`** (victory bounce), and **`sleep`** (snooze).
- **1-Click Character Switcher**: Switch companions anytime directly from the top status pill (`• Matcha`) or the **🎀 Wardrobe** tab.

### 🧠 2. Long-Term Episodic Memory
- **Persistent Personal Memory**: Remembers facts, user preferences, current coding projects, daily habits, and achievements across desktop restarts.
- **Contextual Recall Injection**: Top relevant memories are dynamically retrieved and supplied to local/cloud LLMs without breaking token budgets.
- **Zero-Latency Heuristic Learning**: Automatically learns facts when you speak or type (*"I love green tea"*, *"I'm working on a Tauri app"*).
- **Dedicated Memory Manager**: Full **🧠 Memory** tab in the Assistant Drawer to view, filter, search, add, or delete memories with complete user privacy.

### 🖥️ 3. Ambient Desktop & OS Context Intelligence
- **Active App & Window Sensing**: Rust backend queries the frontmost active application on macOS to adapt Mochi's behavior.
- **Pomodoro Distraction Guard**: If you switch to YouTube, Reddit, or other distraction apps during a focus sprint for > 20s, Mochi gently raps on the glass (`knock` gesture) with a spoken reminder to stay on track.
- **📋 Clipboard Copilot**: 1-click or voice-activated AI actions on your clipboard: *Explain Code*, *Fix Error / Diagnose*, *Summarize*, and *Translate*.

### 🔊 4. Procedural Sound FX & Ambient Soundscape
- **Zero-Dependency Web Audio Foley**: Pure synthesized audio design for gentle feedback: pokes (boing), pats (warm chime), snacks (munch), task completion (fanfare), and glass knocks.
- **Focus Ambient Soundscape**: Procedurally generated **Gentle Rain 🌧️**, **Ocean Waves 🌊**, and **Cozy Lo-Fi Pad ☕** with live volume controls to accompany Pomodoro sprints.

### 🎙️ 5. Voice & Speech Architecture
- **⚡ Native On-Device ASR (macOS)**: Uses WebKit's native Web Speech API (Apple Speech Dictation) for zero network latency and private, offline transcription.
- **🎙️ Silero VAD**: Voice Activity Detection via ONNX WebAssembly with energy fallback to detect voice intent in real time.
- **⚡ Instant Barge-In**: Interrupt your companion mid-sentence anytime you start speaking. Audio immediately halts and pivots to your new question.
- **🛡️ Acoustic Echo Guarding**: 350ms reverberation suppression to prevent self-hearing feedback loops while keeping quick follow-up phrases responsive.
- **🔊 Neural Text-to-Speech**: High-fidelity speech synthesis via edge-tts voice profiles (`Ana`, `Maisie`, `Ava`, `Aria`, `Jenny`) or native macOS `say`/`afplay`.
- **🐍 Optional Python Companion Server**: Headless server (`server/example_server.py`) offering `faster-whisper` and WebSocket streaming for non-macOS or headless setups.

### 📸 3. Screen Vision & Multimodal Inspection
- **Hands-Free Voice Query**: Say *"Mochi, see what's on my screen"*, *"What's on my screen?"*, or *"Look at this error"*.
- **1-Click Screen Capture**: Click the **📸** icon in the toolbar or paste screenshots directly (`Cmd+V`).
- **Immediate Analysis**: Captures your monitor instantly via Tauri's native `screencapture` command and submits it to the Vision model in a single seamless turn.
- **Extended Follow-up Turn**: Automatically grants a 35-second continuous listening window so you can ask follow-up questions without re-triggering.
- **Flexible Backends**: Supports local LM Studio vision models or OpenAI-compatible vision endpoints.

### 🎮 4. Productivity RPG, Gamification & 3D Wardrobe
- **Leveling System**: Progress from *🌱 Novice Sprout* to *👑 Productivity Legend* across 100 levels.
- **Mochi Coins (`🪙`) & EXP**: Earn rewards for completing tasks, logging water, stretching, and finishing Pomodoro sprints.
- **Productivity Streaks**: Track consecutive daily focus days (🔥).
- **🎀 3D Wardrobe Accessories**: Equip and unlock 3D accessories attached directly to humanoid rig bones:
  - 👓 **Study Glasses** (`head` bone)
  - 🐱 **Neko Cat Ears** (`head` bone)
  - 👑 **Mini Gold Crown** (`head` bone)
  - ☕ **Warm Coffee Mug** (`rightHand` bone)
  - 🎧 **DJ Headphones** (`head` bone)
  - 🌸 **Sakura Hairpin** (`head` bone)

### 🍅 5. Focus & Pomodoro Sprints
- **Voice or Click Activation**: Say *"Start a 25-minute focus on slides"* or click **🍅 Focus** in the toolbar.
- **Floating Countdown Pill**: Compact live timer showing elapsed time and focus target.
- **Work & Break Cycles**: 25m work / 5m short break / 15m long break with cheerful spoken motivation and affection bonuses.

### 🌅 6. Daily Routines & Emotional Wellness
- **🌅 Morning Briefing**:
  - Say *"Good morning Mochi"* or click **🌅 Briefing**.
  - Summarizes local weather, open to-do items, and a mindful spark.
  - Automatic wake-up greeting between 5:00 AM and 12:00 PM.
- **🌇 End-of-Work Mood Check-in**:
  - Say *"I'm done working"* or click **🌇 Wrap Up**.
  - Choose your mood (🌟 Great, 🍵 Calm, 😴 Tired, 😤 Stressed, 🥺 Overwhelmed) with custom notes.
  - Mochi responds with empathetic advice and saves the entry to your Reflection Journal.
- **💧 Hydration & 🧘 Stretch Reminders**: Proactive nudges when your timer elapses; log them hands-free (*"I drank water"*).

### 🌐 7. Autonomous Web Search & URL Summarization
- **Multi-Source Live Search**: Ask *"Search the web for latest AI news"* or *"Look up weather in Tokyo"*.
- **URL Reader**: Speak or paste links (*"Read page https://news.ycombinator.com"*) to extract clean text and hear key takeaways.
- **Zero API Keys Required**: Built-in fallback stack (wttr.in, Google News RSS, OpenStreetMap, Bing HTML, Wikipedia) with optional Tavily API support.

### 🖥️ 8. Desktop & System Tray Integration
- **Transparent Frameless Window**: 360×520 floating companion (`transparent: true`, borderless, shadowless, always-on-top, draggable).
- **Global Hotkey (`Cmd+Shift+P` / `Ctrl+Shift+P`)**: Summon Mochi anywhere, anytime.
- **Idle Auto-Pop (120s)**: Rust background thread detects mouse inactivity; Mochi gently fades in with affection points.
- **Scrollable / Draggable Action Bar**: Compact, horizontally scrollable toolbar with clean connection status indicator (`• Matcha`).

---

## 🏗️ Architecture & Project Structure

```
mochi-pet-tauri/
├── src-tauri/                      # Rust Desktop Backend (Tauri v2)
│   ├── Cargo.toml                  # Tauri v2, device-query, tokio, regex, base64
│   ├── tauri.conf.json             # Window geometry, transparency, tray & permissions
│   ├── icons/                      # App icons and monochrome template tray icons
│   └── src/
│       └── main.rs                 # Native commands: screen capture, cursor tracking, idle watcher, TTS, web search
├── src/                            # Frontend Application (Svelte 4 + TypeScript)
│   ├── App.svelte                  # Root coordinator: voice loops, state, docks, modals, toolbar
│   ├── PetCanvas.svelte            # Mode 1: 2D interactive SVG Dumpling (Tamagotchi)
│   ├── AnimeGirlCanvas.svelte      # Mode 2: 2.5D layered animated sprite puppet
│   ├── Vrm3DCanvas.svelte          # Modes 3 & 4: Three.js VRM 1.0 3D humanoid canvas
│   ├── components/
│   │   ├── AssistantDrawer.svelte  # Notes, Tasks, Wardrobe, Focus, Web, Mood Journal
│   │   ├── AvatarPicker.svelte     # 4-character avatar selection card
│   │   ├── MoodCheckinModal.svelte # End-of-work mood & reflection check-in
│   │   ├── MorningBriefingModal.svelte # Morning digest & weather briefing modal
│   │   └── OnboardingModal.svelte  # First-time pet name & user name setup
│   └── lib/
│       ├── assistant.ts            # Action dispatcher & voice intent parser
│       ├── audio.ts                # Audio playback, barge-in controller, TTS dispatcher
│       ├── autonomousCompanion.ts  # Audio beat detection (60-160 BPM dance) & daydreaming
│       ├── focus.ts                # Pomodoro focus session store & timer
│       ├── gamification.ts         # EXP, Leveling (1-100), Mochi Coins, streaks & shop
│       ├── lmStudio.ts             # LM Studio & OpenAI proxy, model ping, vision query
│       ├── mood.ts                 # Hunger, energy, affection Tamagotchi state store
│       ├── moodTracker.ts          # Daily user mood reflection history & analytics
│       ├── morningBriefing.ts      # Morning briefing data aggregator & weather
│       ├── profile.ts              # Persistent user settings & character profile store
│       ├── reactions.ts            # Particle & visual effect triggers for care actions
│       ├── speechRecognition.ts    # Continuous Web Speech API wrapper with auto-restart
│       ├── vad.ts                  # Silero VAD ONNX web worker & energy detector
│       ├── wakeWord.ts             # "Hey Mochi" / "Hey Matcha" gate & conversation timer
│       ├── webSearch.ts            # Web search synthesis & URL page summarizer
│       └── vrm/
│           ├── animator.ts         # Procedural VRM rig bone animator, visemes, gestures
│           ├── materials.ts        # MToon / PBR shader lighting & safe color cloning
│           └── wardrobe.ts         # 3D accessory procedural meshes & bone attachments
├── public/
│   └── models/
│       ├── mina.vrm                # Mina 3D VRM 1.0 humanoid avatar
│       └── qiqi.vrm                # Qiqi 3D VRM 1.0 humanoid avatar
└── server/
    ├── example_server.py           # Optional Python FastAPI + WebSocket + Edge-TTS bridge
    └── requirements.txt            # Python dependencies (faster-whisper, edge-tts)
```

---

## 🚀 Getting Started

### Prerequisites
- **Node.js**: v18+ and `npm`
- **Rust**: `rustc` and `cargo` (v1.75+) — [Install Rust](https://rustup.rs/)
- **LM Studio** *(Recommended)*: Download and run [LM Studio](https://lmstudio.ai/) with your preferred local model (e.g. `lfm3-audio-2b`, `qwen2.5-coder`, `mistral`, or `llama-3.2`).
- **macOS / Windows**: macOS 12+ or Windows 10/11.

---

### Step 1: Clone & Install Dependencies
```bash
git clone https://github.com/rezastd/mochi-pet-tauri.git
cd mochi-pet-tauri
npm install
```

### Step 2: Configure Local AI (LM Studio)
1. Open **LM Studio**.
2. Download or load a local chat model (such as `lfm3-audio-2b` or any GGUF instruct model).
3. Start the **Local Server** (default: `http://localhost:1234`).
4. *(Optional Vision)*: Load a vision-capable model (like `Qwen2-VL` or `Llama-3.2-Vision`) or provide an OpenAI API key in Settings.

### Step 3: Run Desktop Pet in Development
```bash
npm run tauri dev
```

---

### Step 4: (Optional) Run Python Audio Companion Server
> **Note**: On macOS, speech recognition runs completely on-device without this server! This step is only needed if you want headless WebSocket streaming, `faster-whisper` on non-Mac systems, or server-side `edge-tts`.

```bash
cd server
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python3 example_server.py --port 8765
```

---

## ⌨️ Controls & Shortcuts

| Shortcut / Action | Action |
|---|---|
| `Cmd+Shift+P` / `Ctrl+Shift+P` | **Summon / Toggle Pet Window** |
| `Cmd+V` | **Paste screenshot** for instant vision analysis |
| Click `• Matcha` Pill | **Open Character & Wardrobe Switcher** |
| Click 👁️ Icon | **Toggle Ambient Gaze Tracking** |
| Click 📸 Icon | **Capture Screen & Analyze with Vision** |
| Click ⛅ Icon | **Open Morning Briefing** |
| Click 🍅 Icon | **Start Pomodoro Focus Sprint** |
| Click 🌅 Icon | **Open End-of-Day Mood Check-in** |
| Click 📊 Icon | **Open Level, EXP & Productivity Stats** |
| Click ⚙️ Icon | **Open Settings & Model Configuration** |
| Horizontal Drag / Wheel | **Shift quick action toolbar** |

---

## 🛠️ Tauri IPC Commands Reference

| Command | Arguments | Return | Description |
|---|---|---|---|
| `show_pet_window` | — | `void` | Shows and positions the pet window at the bottom-right. |
| `hide_pet_window` | — | `void` | Hides the pet window. |
| `get_cursor_relative` | `window` | `CursorRelative` | Returns desktop mouse position relative to the pet window for gaze tracking. |
| `start_idle_watcher` | `threshold_seconds` | `void` | Background thread monitoring inactivity to auto-summon Mochi. |
| `capture_screen` | `interactive: bool` | `String` (Base64) | Captures display or selection into a base64 image data URL. |
| `speak_macos_native` | `text`, `voice`, `rate` | `Result<(), String>` | Synthesizes neural voice via edge-tts or macOS `say`/`afplay`. |
| `stop_macos_native` | — | `Result<(), String>` | Immediately halts speech audio for barge-in interruption. |
| `get_macos_voices` | — | `Vec<String>` | Returns available voice profiles (`Ana`, `Maisie`, `Ava`, `Aria`, `Jenny`). |
| `lm_studio_models` | `base_url` | `Result<String, String>` | Queries LM Studio `/v1/models` without browser CORS restrictions. |
| `lm_studio_chat` | `payload_json`, `base_url`, `api_key` | `Result<String, String>` | Dispatches chat completions to local or remote OpenAI-compatible endpoints. |
| `web_search` | `query`, `max_results`, `engine`, `api_key` | `Result<SearchResponse, String>` | Queries live web search engines with automatic fallbacks. |
| `web_fetch` | `url`, `max_chars` | `Result<WebFetchResult, String>` | Fetches webpage contents and extracts clean, readable text. |
| `get_active_app` | — | `Result<ActiveAppInfo, String>` | Queries frontmost application name and window title on desktop. |
| `read_clipboard` | — | `Result<ClipboardContent, String>` | Reads system clipboard contents safely with character length. |
| `write_clipboard` | `text: String` | `Result<bool, String>` | Writes text directly to the system clipboard. |

---

## 🔐 Code Signing

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- See [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md) for our signing roles, artifact scope, and privacy policy.
- See [docs/SIGNPATH_SETUP.md](docs/SIGNPATH_SETUP.md) for instructions on configuring GitHub Actions + SignPath Foundation for Windows releases.

---

## 📜 License

MIT License. See [LICENSE](LICENSE) for details.
