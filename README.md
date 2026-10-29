# Mochi Pet 🍡 — Desktop Companion & AI Assistant

Desktop Tamagotchi companion and personal productivity assistant powered by **LFM3-Audio-2B** (via **LM Studio** or PyTorch) with **Tauri v2**, **Svelte**, and **Rust**.

Lives in your menu bar / system tray, pops up when you're idle, listens with Silero Voice Activity Detection (VAD), and speaks in streaming audio with barge-in support.

---

## ✨ Features

### 🐾 Desktop Pet & Tamagotchi
- **System Tray Summon**: Lives in macOS menu bar / Windows system tray. Click icon or menu to pop Mochi anywhere.
- **Global Hotkey (`Cmd+Shift+P` / `Ctrl+Shift+P`)**: Summons Mochi instantly even when deep in code.
- **Idle Auto-Pop (120s)**: Monitors mouse activity. After 120s idle, Mochi fades in with an affection boost (`+affection`) to check in on you.
- **Transparent Frameless Window**: 360×460 floating companion window (`transparent: true`, borderless, shadowless, always-on-top, draggable).
- **Tamagotchi Mood & State System**: Tracks hunger, energy, and affection over time with persistent storage and interactive feeding/petting.

### 🤖 Personal Assistant & Voice Suite
- **🧠 LM Studio Local LFM3 Integration**: Automatically connects to your local **LM Studio** server running `lfm3-audio-2b` at `http://localhost:1234/v1` for 100% private, local inference.
- **🌅 End-of-Work Mood Check-in**:
  - Whenever you finish work, Mochi asks: *"How's today going? How do you feel today?"*
  - Choose your mood (🌟 Great, 🍵 Calm, 😴 Tired, 😤 Stressed, 🥺 Overwhelmed) or tell Mochi by voice (*"I'm done working and feeling tired"*).
  - Mochi responds with empathetic spoken advice, awards affection, and saves to your Reflection History!
- **✅ Voice Tasks & To-Dos**: Say *"Add task finish quarterly slides"* or *"Done with review PR"*.
- **💧 Drink & 🧘 Stretch Reminders**:
  - Spoken reminders when your timer rings: *"Hey Alex! Time for a fresh glass of water! 💧"*
  - Hands-free logging: Say *"I drank water"* or *"I stretched"*.
- **💡 Ideation & Brainstorming Partner**: Speak your brainstorm topic out loud and Mochi bounces creative angles back and saves them to your Ideas list.
- **🌐 Autonomous Internet Access & Web Search / Fetch**:
  - **Live Web Search**: Ask *"Search the web for latest AI news"* or *"Look up quantum computing"* or *"What's the weather in Tokyo?"*. Mochi searches the live web, extracts fresh answers, and speaks the summary!
  - **URL Reading & Web Fetch**: Paste or speak any link (e.g. *"Read page https://news.ycombinator.com"*). Mochi fetches the page, strips ads/scripts, and gives you key takeaways.
  - **Zero Setup Required**: Built-in global search engine (no API keys required), with optional support for Wikipedia and Tavily API.
  - **Dedicated Web Drawer**: Interactive tab with search bar, quick suggestion chips, live result links, and 1-click "Summarize with Mochi".
- **👋 Interactive Onboarding**: Personalize your companion! Choose your companion's name and introduce yourself.
- **⚡ Barge-In Interruption**: Interrupt Mochi mid-sentence anytime you start talking!

---

## 🏗️ Architecture

```
mochi-pet/
├─ package.json
├─ vite.config.ts
├─ index.html
├─ src/
│  ├─ App.svelte                    # Root + pet window & assistant docks
│  ├─ PetCanvas.svelte              # Transparent SVG canvas & animations
│  ├─ components/
│  │  ├─ OnboardingModal.svelte     # First-time pet & user setup
│  │  ├─ MoodCheckinModal.svelte    # End-of-work mood & reflection check-in
│  │  └─ AssistantDrawer.svelte     # Notes, Tasks, Care, Ideation, Mood Journal
│  └─ lib/
│     ├─ profile.ts                 # Companion & user profile store
│     ├─ moodTracker.ts             # User mood reflection store & history
│     ├─ assistant.ts               # Action dispatcher & voice intent parser
│     ├─ vad.ts                     # Silero VAD / RMS energy wrapper
│     ├─ mood.ts                    # Hunger / energy / affection store
│     └─ audio.ts                   # Speech synthesis & barge-in controller
├─ src-tauri/
│  ├─ tauri.conf.json               # Transparent window & tray config
│  ├─ icons/                        # App & monochrome template tray icons
│  └─ src/main.rs                   # Tray + idle watcher + global hotkey
└─ server/
   ├─ example_server.py             # LFM3 (LM Studio / HF) WebSocket server
   └─ requirements.txt              # Python dependencies
```

---

## 🚀 Quick Start with LM Studio

### 1. Ensure LM Studio is Running
Open LM Studio on this machine and load `lfm3-audio-2b`. Start the local inference server (running on `http://localhost:1234`).

### 2. Start Mochi Backend Server
```bash
python3 server/example_server.py --port 8765
```
*The server will automatically detect LM Studio at `http://localhost:1234/v1` and hook into `lfm3-audio-2b`!*

### 3. Launch Desktop Pet
```bash
npm run tauri dev
```

- When you stop working, click **🌅 Wrap Up** or say *"Mochi, I'm done working"* to check in and record your reflection.
- Press **`Cmd+Shift+P`** (or `Ctrl+Shift+P`) anytime to summon your pet.
