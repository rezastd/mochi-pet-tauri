# Mochi Pet 🍡 — Voice, Speech & Screen Vision Guide

This document covers the implementation, configuration, and natural language interfaces for voice interaction, audio synthesis, and multimodal screen vision in **Mochi Pet**.

---

## 1. Speech Recognition & Audio Pipeline

```mermaid
sequenceDiagram
    autonumber
    actor User as User Speech
    participant Mic as Microphone Stream
    participant VAD as Silero VAD (ONNX WASM)
    participant ASR as Web Speech API (Apple Dictation)
    participant Brain as LLM Brain (LM Studio / OpenAI)
    participant TTS as Neural TTS (edge-tts / say)
    participant AudioOut as Audio Output

    User->>Mic: "Hey Matcha, what's on my screen?"
    Mic->>VAD: Real-time Audio Frames
    VAD->>ASR: Voice Activity Start Detected
    ASR->>ASR: Continuous Speech Transcription
    ASR-->>Brain: Emitted Transcript
    
    rect rgb(240, 248, 255)
        Note over Brain,TTS: Screen Vision & Intent Resolution
        Brain->>Brain: Parse intent: capture_screen
        Brain->>TTS: "Looking at your screen right now! 📸"
        TTS->>AudioOut: Streamed Voice Synthesis
    end

    opt User Barge-In Interruption
        User->>Mic: Interrupts mid-sentence ("Wait, stop!")
        VAD->>AudioOut: Cancel Audio Playback (bargeIn)
        AudioOut--xAudioOut: Audio Instantly Silenced
    end
```

### A. On-Device Speech Recognition (macOS)
On macOS, speech recognition uses WebKit's native implementation of the **Web Speech API**:
- **100% On-Device**: Uses Apple Speech Dictation engine built directly into macOS.
- **Zero Latency**: Transcripts are emitted without sending audio over a local network or third-party cloud.
- **Continuous Listening & Auto-Restart**: Managed in `src/lib/speechRecognition.ts` with exponential backoff on `onend` events, ensuring uninterrupted listening across sleep/wake and focus transitions.

### B. Voice Activity Detection (Silero VAD)
- **Engine**: `@ricky0123/vad-web` running Silero VAD as an ONNX WebAssembly worker.
- **RMS Fallback**: When Silero VAD is unavailable or initializing, an RMS audio energy detector measures microphone levels directly via the Web Audio API.

### C. Acoustic Echo Cancellation & Guarding
To prevent the companion from hearing its own voice through the microphone:
- **Speech Suppression**: When the companion speaks, incoming audio frames are guarded.
- **350ms Reverberation Filter**: After TTS finishes speaking, a 350ms cooldown prevents room reverberation from being parsed as new user speech, while preserving rapid 1-to-2 word spoken follow-ups (e.g. *"Yes"*, *"Next"*, *"Clear"*).

### D. Barge-In Interruption
- The instant user speech is detected by Silero VAD or typed into the prompt box, active speech synthesis is cancelled immediately (`audioPlayer.bargeIn()`, `stop_macos_native`).

---

## 2. Screen Vision & Multimodal Inspection

```mermaid
flowchart LR
    VoicePrompt["Voice Query:\n'See what's on my screen'"] --> Matcher["Pattern Matcher in assistant.ts"]
    Matcher --> ScreenCap["Tauri IPC: capture_screen"]
    ScreenCap --> JPEG["Base64 JPEG Data URL"]
    JPEG --> VisionLLM["queryVisionBackend\n(LM Studio / OpenAI Vision)"]
    VisionLLM --> VoiceAnswer["Spoken Analysis +\n35s Continuous Follow-up Window"]
```

### A. How Screen Vision Works
1. **Trigger**:
   - Spoken command: *"see what's on my screen"*, *"what's on my screen"*, *"can you see my screen"*, *"look at my screen"*, *"check my screen"*, or *"inspect this error"*.
   - Toolbar button: Click the **📸** icon.
   - Clipboard: Press `Cmd+V` while focusing the window.
2. **Screen Capture**:
   - The Rust backend executes macOS `screencapture -x -C` to capture the display silently into a temporary JPEG file.
   - Converts the image into a Base64 data URL and passes it to the frontend via Tauri IPC.
3. **Vision Model Analysis**:
   - Dispatches the image and user prompt to `queryVisionBackend` (`src/lib/lmStudio.ts`).
   - If connected to a local LM Studio vision model (e.g. `Qwen2-VL`, `Llama-3.2-Vision`), it uses the local endpoint.
   - If an OpenAI API key is configured in Settings, it falls back seamlessly to `gpt-4o-mini` vision.
4. **Continuous Conversation Extension**:
   - When screen vision is executed, the wake-word conversation timer automatically extends to **35 seconds**.
   - You can speak follow-up questions directly without needing to say *"Hey Matcha"* again.

---

## 3. Natural Language Voice Commands Catalog

| Intent | Spoken Examples | Desktop Action |
|---|---|---|
| **Screen Vision** | *"What's on my screen?"*<br>*"Look at this code error"*<br>*"Can you see my screen?"* | Captures display snapshot and submits to Vision LLM. |
| **Pomodoro Focus** | *"Start a 25-minute focus on slides"*<br>*"Start focus timer"*<br>*"Stop focus timer"* | Starts or stops Pomodoro countdown timer with live badge. |
| **Morning Briefing** | *"Good morning Mochi"*<br>*"Morning briefing"* | Plays audio summary of local weather, to-dos, and daily motivation. |
| **Tasks & To-Dos** | *"Add task review pull request"*<br>*"I finished the slides"*<br>*"What are my tasks?"* | Manages persistent to-do list in Tasks store. |
| **Notes & Ideas** | *"Take a note: team sync at 3pm"*<br>*"I have an idea: desktop companion app"* | Saves entry to Notes or Ideas drawer. |
| **Wellness & Care** | *"I drank water"*<br>*"I stretched"*<br>*"Feed Mochi a snack"* | Awards EXP, coins, and updates Tamagotchi hunger/hydration. |
| **Mood Check-in** | *"I'm done working and feeling tired"*<br>*"I'm feeling great today"* | Opens daily reflection dialog and logs mood history. |
| **Web Search** | *"Search the web for latest AI news"*<br>*"What's the weather in Tokyo?"* | Scrapes web search results and speaks a concise answer. |
| **URL Summarization** | *"Read page https://news.ycombinator.com"* | Fetches page, strips markup, and reads summary. |
| **Gestures & Dancing** | *"Dance for me!"*<br>*"Wave to me"*<br>*"Give me a twirl"* | Triggers 3D bone animation gestures and particles. |
