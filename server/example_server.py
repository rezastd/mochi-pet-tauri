#!/usr/bin/env python3
"""
Mochi Pet - LFM3-Audio-2B Speech & Assistant Server
Integrates with local LM Studio (http://localhost:1234/v1) running lfm3-audio-2b.
Ensures cute, natural companion neural voices (edge-tts) and clean action handling.

Usage:
  python example_server.py --port 8765
  python example_server.py --port 8765 --lm-studio-url http://localhost:1234/v1
  python example_server.py --port 8765 --mock
"""

import argparse
import asyncio
import json
import math
import os
import re
import struct
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
import time
import urllib.error
import urllib.request
import urllib.parse
import base64
import html as html_lib
from typing import Optional, Tuple, Dict, Any, List

try:
    import uvicorn
    from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Response
    from fastapi.middleware.cors import CORSMiddleware
except ImportError:
    print("FastAPI and Uvicorn are required. Install with: pip install fastapi 'uvicorn[standard]'")
    sys.exit(1)

try:
    import edge_tts
    HAS_EDGE_TTS = True
except ImportError:
    HAS_EDGE_TTS = False

parser = argparse.ArgumentParser(description="Mochi Pet LFM3 Assistant Server")
parser.add_argument("--host", type=str, default="127.0.0.1", help="Host address to bind (default: 127.0.0.1)")
parser.add_argument("--port", type=int, default=8765, help="Port to listen on (default: 8765)")
parser.add_argument("--model", type=str, default="lfm3-audio-2b", help="Model name in LM Studio or HF")
parser.add_argument("--lm-studio-url", type=str, default="http://localhost:1234/v1", help="LM Studio API base URL")
parser.add_argument("--codec", type=str, default="liquid", choices=["liquid", "pcm"], help="Audio codec format")
parser.add_argument("--mock", action="store_true", help="Force mock mode without querying LM Studio or PyTorch")
args = parser.parse_args()

app = FastAPI(title="Mochi Pet LFM3 Assistant Server")

ALLOWED_ORIGINS = [
    "http://localhost:1420",
    "http://127.0.0.1:1420",
    "http://localhost:8765",
    "http://127.0.0.1:8765",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

lm_studio_available = False
detected_models: List[str] = []

# Cute neural voice presets
NEURAL_VOICES: Dict[str, Dict[str, str]] = {
    "Ana": {
        "voice": "en-US-AnaNeural",
        "rate": "+8%",
        "pitch": "+10Hz",
        "label": "Ana ✨ (Adorable & Cute Companion)",
    },
    "Maisie": {
        "voice": "en-GB-MaisieNeural",
        "rate": "+5%",
        "pitch": "+8Hz",
        "label": "Maisie 🌸 (Sweet British Girl)",
    },
    "Ava": {
        "voice": "en-US-AvaNeural",
        "rate": "+8%",
        "pitch": "+14Hz",
        "label": "Ava 🎀 (Cheerful & Expressive)",
    },
    "Aria": {
        "voice": "en-US-AriaNeural",
        "rate": "+8%",
        "pitch": "+12Hz",
        "label": "Aria ☀️ (Playful & Bubbly)",
    },
    "Jenny": {
        "voice": "en-US-JennyNeural",
        "rate": "+5%",
        "pitch": "+8Hz",
        "label": "Jenny 🍵 (Warm & Cozy)",
    },
}

# In-memory cache for synthesized neural MP3 audio
tts_cache: Dict[Tuple[str, str], bytes] = {}

# ---------------------------------------------------------------------------
# Local speech-to-text for VAD audio.
# LM Studio's OpenAI endpoint only accepts 'text' / 'image_url' content parts,
# so raw microphone audio can't be sent to lfm3-audio-2b directly. We transcribe
# it locally with faster-whisper and feed the text to the model instead.
# ---------------------------------------------------------------------------
_whisper_model = None
_whisper_failed = False


def _get_whisper():
    global _whisper_model, _whisper_failed
    if _whisper_model is not None or _whisper_failed:
        return _whisper_model
    try:
        from faster_whisper import WhisperModel
        _whisper_model = WhisperModel("base.en", device="cpu", compute_type="int8")
        print("[Mochi Server] faster-whisper (base.en) loaded for voice transcription 🎙️")
    except Exception as e:
        try:
            from faster_whisper import WhisperModel
            _whisper_model = WhisperModel("base", device="cpu", compute_type="int8")
            print("[Mochi Server] faster-whisper (base) loaded for voice transcription 🎙️")
        except Exception as e2:
            _whisper_failed = True
            print(f"[Mochi Server] faster-whisper unavailable ({e}; {e2}). Voice audio will be ignored.")
    return _whisper_model


# Common Whisper hallucinations on silence / noise
_WHISPER_JUNK = {"you", "thank you", "thanks for watching", "bye", ".", "thank you.", "you."}


def transcribe_float32_pcm(raw: bytes, sample_rate: int = 16000, pet_name: str = "") -> str:
    """Transcribe little-endian Float32 mono PCM (from the browser VAD) to text."""
    try:
        import numpy as np
    except ImportError:
        return ""
    model = _get_whisper()
    if model is None or not raw:
        return ""
    audio = np.frombuffer(raw, dtype=np.float32).copy()
    duration_sec = audio.size / float(sample_rate)
    if duration_sec < 0.25:  # < 250ms, too short to be a real utterance
        return ""

    # Sanitize NaNs/Infs and gently normalize quiet desk-distance speech
    if not np.all(np.isfinite(audio)):
        audio = np.nan_to_num(audio, nan=0.0, posinf=0.0, neginf=0.0)
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    rms = float(np.sqrt(np.mean(audio * audio))) if audio.size else 0.0
    if peak < 0.005 or rms < 0.0015:
        print(f"[Mochi Server] Audio too quiet (dur={duration_sec:.2f}s, peak={peak:.4f}, rms={rms:.4f}), skipping.")
        return ""
    if peak < 0.35:
        gain = min(0.75 / peak, 12.0)
        audio = np.clip(audio * gain, -1.0, 1.0)

    # Bias recognition toward the companion's names ("Mochi", "Matcha", and custom pet_name)
    companion_names = {pet_name.strip()} if pet_name and pet_name.strip() else set()
    companion_names.add("Mochi")
    companion_names.add("Matcha")
    names_str = ", ".join(sorted(companion_names))
    initial_prompt = f"Hey Matcha! Hey Mochi! Talking to {names_str}."

    # Short clips (< 4s) are already speech-segmented by client VAD; running a second
    # aggressive VAD filter inside faster-whisper can clip short wake phrases ("Hey Matcha").
    use_vad_filter = duration_sec >= 4.0
    segments, _info = model.transcribe(
        audio,
        language="en",
        beam_size=3,
        vad_filter=use_vad_filter,
        condition_on_previous_text=False,
        initial_prompt=initial_prompt,
    )
    parts = [s.text.strip() for s in segments if getattr(s, "no_speech_prob", 0.0) < 0.65]
    text = " ".join(p for p in parts if p).strip()
    print(f"[Mochi Server] Audio {duration_sec:.2f}s (peak={peak:.3f}, rms={rms:.3f}) -> raw STT: \"{text}\"")
    if text.lower().strip(" .!?,") in _WHISPER_JUNK:
        return ""
    return text

def check_lm_studio(url: str, model_name: str) -> bool:
    """Checks if LM Studio server is running locally and updates detected_models."""
    global lm_studio_available, detected_models
    try:
        req = urllib.request.Request(f"{url}/models", headers={"User-Agent": "MochiPet/1.0"})
        with urllib.request.urlopen(req, timeout=2.5) as resp:
            data = json.loads(resp.read().decode())
            models = [m.get("id") for m in data.get("data", []) if m.get("id")]
            detected_models = models
            lm_studio_available = True
            return True
    except Exception:
        lm_studio_available = False
        return False

def safe_user_name(user_name: str, pet_name: str) -> str:
    """Guarantees user_name is never identical to pet_name so Mochi never greets itself."""
    u = (user_name or "Friend").strip()
    p = (pet_name or "Mochi").strip()
    if not u or u.lower() == p.lower():
        return "Friend"
    return u

def fix_self_addressing(text: str, pet_name: str, user_name: str) -> str:
    """Fixes small-model confusion where the model says 'Hi Matcha!' instead of 'Hi <user_name>!'."""
    if not text or not pet_name:
        return text
    target_user = safe_user_name(user_name, pet_name)
    p = re.escape(pet_name.strip())
    # 1. Greeting + pet_name: "Hi Matcha", "Hello, Matcha", "Hey there, Matcha", "Good morning Matcha"
    text = re.sub(
        rf"\b(hi|hello|hey|yo|hiya|howdy|morning|afternoon|evening|there|dear|welcome|greetings|thanks|thank you)(\s+there)?,?\s+{p}\b",
        lambda m: f"{m.group(1)}{m.group(2) or ''} {target_user}",
        text,
        flags=re.IGNORECASE,
    )
    # 2. Addressing at end of clause after comma: "How are you, Matcha?", "You did great, Matcha!"
    text = re.sub(
        rf",\s*{p}(?=[!?.\s]|$)",
        f", {target_user}",
        text,
        flags=re.IGNORECASE,
    )
    return text

def extract_actions_and_clean(content: str, user_name: str, pet_name: str) -> Tuple[str, Optional[Dict[str, Any]], str]:
    """Extracts [ACTION: name {...}] or [ADD_TASK ...] tags from model output and guarantees clean, cute dialogue."""
    target_user = safe_user_name(user_name, pet_name)
    action = None

    # 1. Standard [ACTION: name {json}]
    action_match = re.search(r"\[ACTION:\s*([a-zA-Z0-9_]+)(?:\s+([\s\S]*?))?\]", content)
    if action_match:
        act_name = action_match.group(1).lower()
        raw_json = action_match.group(2)
        act_data = {}
        if raw_json:
            raw_json = raw_json.strip()
            try:
                act_data = json.loads(raw_json)
            except Exception:
                m_match = re.search(r'["\']?mood["\']?\s*:\s*["\']?([a-zA-Z]+)', raw_json)
                if m_match:
                    act_data["mood"] = m_match.group(1)
        action = {"action": act_name, "data": act_data}
    else:
        # 2. Check for small-model variant tags: [SEARCH "..."], [WEB_SEARCH: "..."], [ADD_TASK "..."]
        search_match = re.search(r"\[(?:SEARCH|WEB_SEARCH):?\s*[\"']?([\s\S]*?)[\"']?\]", content, re.IGNORECASE)
        if search_match:
            action = {"action": "web_search", "data": {"query": search_match.group(1).strip()}}
        else:
            task_match = re.search(r"\[ADD_TASK:?\s*[\"']?([\s\S]*?)[\"']?\]", content, re.IGNORECASE)
            if task_match:
                task_text = task_match.group(1).strip()
                # If model mistakenly formatted a search query as a task (e.g. "Find fancy restaurants in Bogor")
                if re.match(r"^(?:find|search|look up|check|browse|recommend)\s+", task_text, re.IGNORECASE):
                    action = {"action": "web_search", "data": {"query": task_text}}
                else:
                    action = {"action": "add_task", "data": {"text": task_text}}

    # Clean out ANY bracket tags like [ACTION: ...], [ADD_TASK ...], [SEARCH ...] from spoken text
    clean_text = re.sub(r"\[(?:ACTION|[A-Z_]+):?[\s\S]*?\]", "", content).strip()
    clean_text = clean_text.strip("*_`~\"' ")
    clean_text = fix_self_addressing(clean_text, pet_name, target_user)

    # Fallback to cheerful companion reply if model only outputted the action tag
    if not clean_text:
        if action:
            act = action["action"]
            if act == "log_mood":
                clean_text = f"Logged your mood reflection, {target_user}! You did great today, rest well! 🌅"
            elif act == "log_water":
                clean_text = f"Logged your water glass, {target_user}! Stay refreshed! 💧"
            elif act == "log_stretch":
                clean_text = f"Awesome stretch break, {target_user}! 🧘"
            elif act == "add_task":
                clean_text = f"Added that to your to-dos, {target_user}! ✅"
            elif act == "save_idea":
                clean_text = f"Loved that idea! Saved it to your Ideas list, {target_user}! 💡"
            elif act == "web_search":
                clean_text = f"Searching the web for you, {target_user}! 🌐"
            elif act == "web_fetch":
                clean_text = f"Reading that page for you, {target_user}! 🌐"
            elif act == "capture_screen":
                clean_text = f"Looking at your screen right now, {target_user}! 📸"
            else:
                clean_text = f"{pet_name} is right here with you, {target_user}! 🍡"
        else:
            clean_text = f"Hi {target_user}! {pet_name} is so happy to hear you! 🍡"

    pet_mood = "happy"
    lower = clean_text.lower()
    if any(w in lower for w in ["yay", "awesome", "great", "idea", "spark", "excited", "!"]):
        pet_mood = "excited"
    elif any(w in lower for w in ["tired", "sleep", "rest", "night", "unwind"]):
        pet_mood = "sleepy"
    elif any(w in lower for w in ["tea", "water", "hydrate", "relax", "calm", "steady"]):
        pet_mood = "chilling"

    return clean_text, action, pet_mood

def query_lm_studio_sync(
    prompt: str,
    user_name: str,
    pet_name: str,
    history: list,
    base_url: Optional[str] = None,
    api_key: Optional[str] = None,
    model_name: Optional[str] = None,
) -> Tuple[str, Optional[Dict[str, Any]], str]:
    """Queries OpenAI-compatible chat completion endpoint (local LM Studio, Ollama, or 3rd party API)."""
    target_user = safe_user_name(user_name, pet_name)
    target_url = (base_url or args.lm_studio_url).rstrip("/")
    target_model = model_name or args.model

    system_prompt = (
        f"Your name is {pet_name}. You are a cute, sweet, cozy desktop companion.\n"
        f"The human user talking to you is named {target_user}.\n"
        f"CRITICAL IDENTITY RULE: YOUR name is {pet_name}. The human's name is {target_user}. "
        f"When {target_user} says 'Hey {pet_name}' or 'Hi {pet_name}', they are calling YOUR name! "
        f"You must greet them back as 'Hi {target_user}!' — NEVER call the human {pet_name}!\n"
        f"Guidelines:\n"
        f"1. Reply with 1 short, cheerful, loving sentence speaking directly to {target_user}.\n"
        f"2. If {target_user} is just greeting you or chatting, NEVER output an action tag.\n"
        f"3. Only append an action tag [ACTION: <action_name> <json>] if {target_user} specifically asks to:\n"
        f"   - Add a task: [ACTION: add_task {{\"text\": \"...\"}}]\n"
        f"   - Complete a task: [ACTION: complete_task {{\"text\": \"...\"}}]\n"
        f"   - Log water: [ACTION: log_water]\n"
        f"   - Log stretch: [ACTION: log_stretch]\n"
        f"   - Save an idea: [ACTION: save_idea {{\"content\": \"...\"}}]\n"
        f"   - Log mood / wrap up work: [ACTION: log_mood {{\"mood\": \"great|calm|tired|stressed|overwhelmed\", \"note\": \"...\"}}]\n"
        f"   - Search internet/web: [ACTION: web_search {{\"query\": \"...\"}}]\n"
        f"   - Fetch / read a webpage: [ACTION: web_fetch {{\"url\": \"...\"}}]\n"
        f"   - Inspect / look at screen, desktop, code or errors: [ACTION: capture_screen {{\"autoAnalyze\": true, \"prompt\": \"...\"}}]\n"
        f"4. SEARCH VS TASKS: When {target_user} asks to find information, places, restaurants, news, facts, or questions needing web knowledge (e.g. 'find me fancy restaurant in bogor'), you MUST search the internet: [ACTION: web_search {{\"query\": \"<search query>\"}}]. NEVER output [ADD_TASK ...] for questions, searches, or place/restaurant requests!\n"
    )

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": f"Hey {pet_name}!"},
        {"role": "assistant", "content": f"Hi {target_user}! I'm {pet_name}, and I'm so happy to hang out with you today!"},
    ]
    for h in history[-4:]:
        if isinstance(h, dict) and h.get("role") and h.get("content"):
            messages.append(h)
    messages.append({"role": "user", "content": prompt})

    payload = {
        "model": target_model,
        "messages": messages,
        "max_tokens": 90,
        "temperature": 0.7,
    }

    headers = {
        "Content-Type": "application/json",
        "User-Agent": "MochiPet/1.0",
    }
    if api_key and api_key.strip():
        # Sanitize against CRLF injection
        safe_key = "".join(c for c in api_key.strip() if ord(c) >= 32 and ord(c) != 127)
        headers["Authorization"] = f"Bearer {safe_key}"

    req = urllib.request.Request(
        f"{target_url}/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
    )

    with urllib.request.urlopen(req, timeout=30.0) as resp:
        res_data = json.loads(resp.read().decode("utf-8"))
        raw_text = res_data["choices"][0]["message"]["content"]
        clean_text, action, mood = extract_actions_and_clean(raw_text, target_user, pet_name)
        return clean_text, action, mood

async def handle_client_ws(ws: WebSocket):
    global lm_studio_available
    await ws.accept()
    print(f"[Mochi Server] Client connected from {ws.client}")

    user_name = "Friend"
    pet_name = "Mochi"
    chat_history = []
    audio_buffer = []
    current_barge_in = False
    last_speech_text = ""
    last_speech_time = 0.0
    session_base_url = None
    session_api_key = None
    session_model = None

    try:
        while True:
            message = await ws.receive()

            if "text" in message:
                try:
                    payload = json.loads(message["text"])
                    msg_type = payload.get("type")

                    # Extract session model configuration if provided by client
                    m_cfg = payload.get("model_config")
                    if isinstance(m_cfg, dict):
                        session_base_url = m_cfg.get("base_url") or session_base_url
                        session_api_key = m_cfg.get("api_key") or session_api_key
                        session_model = m_cfg.get("model") or session_model

                    if msg_type == "handshake":
                        user_name = payload.get("user_name") or user_name
                        pet_name = payload.get("pet_name") or pet_name
                        print(f"[Mochi Server] Handshake: Companion '{pet_name}' with user '{safe_user_name(user_name, pet_name)}'")
                        continue

                    if msg_type == "barge_in":
                        print("[Mochi Server] Barge-in signal: halting speech playback.")
                        current_barge_in = True
                        audio_buffer = []
                        continue

                    if msg_type == "user_speech":
                        user_utterance = payload.get("text", "").strip()
                        if not user_utterance:
                            continue

                        user_name = payload.get("user_name") or user_name
                        pet_name = payload.get("pet_name") or pet_name
                        target_user = safe_user_name(user_name, pet_name)

                        now = time.time()
                        if user_utterance.lower() == last_speech_text.lower() and (now - last_speech_time) < 2.5:
                            print(f"[Mochi Server] Dropping rapid duplicate utterance: '{user_utterance}'")
                            continue

                        last_speech_text = user_utterance
                        last_speech_time = now

                        print(f"[Mochi Server] User ({target_user}) -> {pet_name}: \"{user_utterance}\"")
                        reply_text = ""
                        action = None
                        pet_mood = "happy"
                        source = "local-rule"

                        # Determine whether we are querying local LM Studio or 3rd party API
                        active_base = session_base_url or args.lm_studio_url
                        active_key = session_api_key
                        active_model = session_model or args.model
                        is_cloud_api = bool(active_key and active_key.strip())

                        if not args.mock:
                            if not is_cloud_api:
                                if not lm_studio_available:
                                    check_lm_studio(active_base, active_model)
                            try:
                                print(f"🚀 [Mochi Server] Querying model ({active_model}) at {active_base} for: '{user_utterance}'")
                                clean_text, act, detected_mood = await asyncio.to_thread(
                                    query_lm_studio_sync,
                                    user_utterance,
                                    target_user,
                                    pet_name,
                                    chat_history,
                                    active_base,
                                    active_key,
                                    active_model,
                                )
                                reply_text = clean_text
                                action = act
                                pet_mood = detected_mood
                                source = f"API ({active_model})" if is_cloud_api else f"LM Studio ({active_model})"
                                chat_history.append({"role": "user", "content": user_utterance})
                                chat_history.append({"role": "assistant", "content": clean_text})
                                print(f"✨ [Mochi Server] Model replied: '{reply_text}'")
                            except Exception as lm_err:
                                print(f"[Mochi Server] Model query error ({lm_err}), fallback.")

                        if not reply_text:
                            lower = user_utterance.lower()
                            if any(g in lower for g in ["hey", "hi", "hello", "mochi", "matcha", pet_name.lower()]):
                                reply_text = f"Hi {target_user}! I'm {pet_name}, so happy to hear you! 🍡"
                                pet_mood = "excited"
                            else:
                                reply_text = f"{pet_name} heard: \"{user_utterance}\"! You're doing wonderful, {target_user}!"
                                pet_mood = "happy"

                        if action:
                            await ws.send_text(json.dumps({
                                "type": "action",
                                "action": action["action"],
                                "data": action.get("data", {})
                            }))

                        await ws.send_text(json.dumps({
                            "type": "text",
                            "text": reply_text,
                            "source": source
                        }))

                        await ws.send_text(json.dumps({
                            "type": "mood",
                            "mood": pet_mood
                        }))

                    elif msg_type == "audio_start":
                        current_barge_in = False
                        audio_buffer = []

                    elif msg_type == "audio_end":
                        if current_barge_in:
                            continue
                        raw_audio = b"".join(audio_buffer)
                        audio_buffer = []
                        # Transcribe locally and hand the text back to the client, which
                        # de-duplicates against Web Speech and sends it as 'user_speech'.
                        try:
                            heard = await asyncio.to_thread(transcribe_float32_pcm, raw_audio, 16000, pet_name)
                        except Exception as stt_err:
                            print(f"[Mochi Server] STT error: {stt_err}")
                            heard = ""
                        if heard:
                            print(f"🎙️ [Mochi Server] Whisper heard: \"{heard}\"")
                            await ws.send_text(json.dumps({"type": "transcript", "text": heard}))
                        continue

                except json.JSONDecodeError:
                    pass

            elif "bytes" in message:
                if not current_barge_in:
                    audio_buffer.append(message["bytes"])

    except WebSocketDisconnect:
        print("[Mochi Server] Client disconnected.")
    except Exception as e:
        print(f"[Mochi Server] WebSocket error: {e}")

@app.websocket("/")
async def ws_root(ws: WebSocket):
    await handle_client_ws(ws)

@app.websocket("/ws/audio")
async def ws_audio(ws: WebSocket):
    await handle_client_ws(ws)

@app.get("/api/voices")
def api_voices():
    return {
        "voices": [
            {"id": k, "label": v["label"], "neural_id": v["voice"]}
            for k, v in NEURAL_VOICES.items()
        ]
    }

@app.post("/api/tts")
async def api_tts(payload: dict):
    text = (payload.get("text") or "").strip()
    voice_key = payload.get("voice") or "Ana"
    if not text:
        return Response(content=b"", media_type="audio/mpeg")

    cfg = NEURAL_VOICES.get(voice_key, NEURAL_VOICES["Ana"])
    cache_key = (voice_key, text)
    if cache_key in tts_cache:
        return Response(content=tts_cache[cache_key], media_type="audio/mpeg")

    if HAS_EDGE_TTS:
        try:
            comm = edge_tts.Communicate(
                text,
                voice=cfg["voice"],
                rate=cfg["rate"],
                pitch=cfg["pitch"],
            )
            audio_bytes = bytearray()
            async for chunk in comm.stream():
                if chunk["type"] == "audio":
                    audio_bytes.extend(chunk["data"])
            if len(audio_bytes) > 256:
                result = bytes(audio_bytes)
                if len(tts_cache) > 64:
                    tts_cache.clear()
                tts_cache[cache_key] = result
                return Response(content=result, media_type="audio/mpeg")
        except Exception as e:
            print(f"[Mochi Server] edge-tts error: {e}")

    return Response(status_code=503, content=b"TTS unavailable")

@app.post("/api/ping")
async def api_ping(payload: dict = {}):
    user_name = safe_user_name(payload.get("user_name", "Friend"), payload.get("pet_name", "Mochi"))
    pet_name = (payload.get("pet_name") or "Mochi").strip()
    base_url = payload.get("base_url")
    api_key = payload.get("api_key")
    model = payload.get("model") or args.model
    t0 = time.time()
    try:
        clean_text, _, _ = await asyncio.to_thread(
            query_lm_studio_sync,
            f"Hi {pet_name}! Confirm you are live and ready to chat!",
            user_name,
            pet_name,
            [],
            base_url,
            api_key,
            model,
        )
        elapsed = round(time.time() - t0, 2)
        return {
            "ok": True,
            "elapsed_sec": elapsed,
            "model": model,
            "reply": clean_text,
        }
    except Exception as e:
        return {
            "ok": False,
            "error": str(e),
            "model": model,
        }

@app.post("/api/chat")
async def api_chat(payload: dict):
    prompt = payload.get("prompt", "")
    pet_name = (payload.get("pet_name") or "Mochi").strip()
    user_name = safe_user_name(payload.get("user_name", "Friend"), pet_name)
    history = payload.get("history", [])
    base_url = payload.get("base_url")
    api_key = payload.get("api_key")
    model = payload.get("model") or args.model
    is_cloud_api = bool(api_key and api_key.strip())

    if not args.mock:
        if not is_cloud_api and not lm_studio_available:
            check_lm_studio(base_url or args.lm_studio_url, model)
        try:
            clean_text, action, mood = await asyncio.to_thread(
                query_lm_studio_sync,
                prompt,
                user_name,
                pet_name,
                history,
                base_url,
                api_key,
                model,
            )
            return {
                "text": clean_text,
                "action": action,
                "mood": mood,
                "source": f"API ({model})" if is_cloud_api else f"LM Studio ({model})",
            }
        except Exception as e:
            print(f"[Mochi Server] /api/chat model query error: {e}")

    return {
        "text": f"Hi {user_name}! I'm {pet_name}, right here with you! 🍡",
        "action": None,
        "mood": "happy",
        "source": "fallback",
    }

def decode_bing_url_py(raw_url: str) -> str:
    try:
        clean_url = raw_url.replace("&amp;", "&")
        parsed = urllib.parse.urlparse(clean_url)
        qs = urllib.parse.parse_qs(parsed.query)
        u_val = qs.get("u", [""])[0]
        if u_val.startswith("a1"):
            b64 = u_val[2:]
            b64 += "=" * (-len(b64) % 4)
            return base64.urlsafe_b64decode(b64).decode("utf-8", errors="ignore")
    except Exception:
        pass
    return raw_url

def is_result_relevant_py(query: str, title: str, snippet: str) -> bool:
    q_lower = query.lower()
    text = f"{title} {snippet}".lower()
    stop_words = {
        "the", "a", "an", "is", "are", "was", "were", "in", "on", "at", "for", "to", "of",
        "and", "or", "from", "with", "by", "what", "where", "who", "when", "how", "find",
        "search", "me", "some", "can", "you", "please", "help", "about", "di", "yang",
        "dan", "ke", "dari", "ini", "itu", "ada", "untuk", "pada", "adalah"
    }
    tokens = [t for t in re.split(r'[^a-zA-Z0-9]+', q_lower) if len(t) >= 3 and t not in stop_words]
    if not tokens:
        return True
    return any(t in text for t in tokens)

def search_bing_py(query: str, max_results: int = 5) -> List[Dict[str, str]]:
    results = []
    try:
        encoded = urllib.parse.quote(query.strip())
        url = f"https://www.bing.com/search?q={encoded}&setlang=en"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                "Accept-Language": "en-US,en;q=0.9",
            },
        )
        with urllib.request.urlopen(req, timeout=8.0) as resp:
            content = resp.read().decode("utf-8", errors="ignore")
            items = re.findall(r'<li class="b_algo"[^>]*>(.*?)</li>', content, re.DOTALL)
            for item in items:
                if len(results) >= max_results:
                    break
                tm = re.search(r'<h2><a[^>]+href="([^"]+)"[^>]*>(.*?)</a></h2>', item)
                sm = re.search(r'<div class="b_caption"><p[^>]*>(.*?)</p>', item)
                if tm:
                    raw_href = tm.group(1)
                    clean_link = decode_bing_url_py(raw_href)
                    clean_title = html_lib.unescape(re.sub(r'<[^>]+>', '', tm.group(2))).strip()
                    clean_snippet = html_lib.unescape(re.sub(r'<[^>]+>', '', sm.group(1))).strip() if sm else ""
                    if clean_title and is_result_relevant_py(query, clean_title, clean_snippet):
                        results.append({
                            "title": clean_title,
                            "url": clean_link,
                            "snippet": clean_snippet,
                        })
    except Exception as e:
        print(f"[Mochi Server] Bing search error: {e}")
    return results

def search_google_news_py(query: str, max_results: int = 5) -> List[Dict[str, str]]:
    results = []
    seen = set()
    clean_q = re.sub(r'^(?:find|search|look up|show me|tell me|can you find)\s+', '', query, flags=re.IGNORECASE).strip()

    queries_to_try = [clean_q]
    alt = re.sub(r'\b(fancy|best|top|recommended|good)\b', '', clean_q, flags=re.IGNORECASE).strip()
    alt = re.sub(r'\s+', ' ', alt)
    if alt and alt.lower() != clean_q.lower():
        queries_to_try.append(alt)

    for q_try in queries_to_try:
        for hl, gl, ceid in [("en-US", "US", "US:en"), ("id", "ID", "ID:id")]:
            url = f"https://news.google.com/rss/search?q={urllib.parse.quote(q_try)}&hl={hl}&gl={gl}&ceid={ceid}"
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=5.0) as resp:
                    data = resp.read()
                    import xml.etree.ElementTree as ET
                    root = ET.fromstring(data)
                    for it in root.findall('.//item'):
                        title = (it.find('title').text or '').strip() if it.find('title') is not None else ''
                        link = (it.find('link').text or '').strip() if it.find('link') is not None else ''
                        pubDate = (it.find('pubDate').text or '').strip() if it.find('pubDate') is not None else ''
                        desc = (it.find('description').text or '').strip() if it.find('description') is not None else ''
                        desc_clean = re.sub(r'<[^>]+>', '', html_lib.unescape(desc)).strip()
                        desc_clean = re.sub(r'\s+', ' ', desc_clean)
                        if title and title not in seen:
                            seen.add(title)
                            snip = f"{desc_clean} ({pubDate})" if pubDate else desc_clean
                            results.append({
                                "title": title,
                                "url": link,
                                "snippet": snip[:250],
                            })
                        if len(results) >= max_results:
                            break
            except Exception:
                pass
            if len(results) >= max_results:
                break
        if len(results) >= max_results:
            break
    return results

def search_osm_places_py(query: str, max_results: int = 5) -> List[Dict[str, str]]:
    clean = re.sub(r'^(?:find|search|recommend|look up)\s+', '', query, flags=re.IGNORECASE).strip()
    clean = re.sub(r'\b(fancy|best|top|fine dining)\b', '', clean, flags=re.IGNORECASE).strip()
    clean = re.sub(r'\s+', ' ', clean)
    if not clean:
        return []
    url = f"https://nominatim.openstreetmap.org/search?q={urllib.parse.quote(clean)}&format=json&limit={max_results}"
    results = []
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "MochiDesktopCompanion/1.0"})
        with urllib.request.urlopen(req, timeout=5.0) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
            for item in data:
                name = item.get("display_name", "")
                t = item.get("type", "place")
                lat = item.get("lat", "")
                lon = item.get("lon", "")
                results.append({
                    "title": f"{item.get('name') or clean.title()} ({t})",
                    "url": f"https://www.openstreetmap.org/?mlat={lat}&mlon={lon}",
                    "snippet": f"Venue/Location: {name}",
                })
                if len(results) >= max_results:
                    break
    except Exception:
        pass
    return results

def check_weather_py(city: str) -> Optional[Dict[str, str]]:
    try:
        clean_city = city.strip()
        if not clean_city:
            return None
        encoded = urllib.parse.quote(clean_city)
        url = f"https://wttr.in/{encoded}?format=%l:+%C+%t+(Humidity:+%h,+Wind:+%w)"
        req = urllib.request.Request(url, headers={"User-Agent": "curl/7.68.0"})
        with urllib.request.urlopen(req, timeout=5.0) as resp:
            text = resp.read().decode("utf-8", errors="ignore").strip()
            if text and "Unknown location" not in text and "<html" not in text:
                return {
                    "title": f"Live Weather for {clean_city}",
                    "url": f"https://wttr.in/{encoded}",
                    "snippet": text,
                }
    except Exception:
        pass
    return None

def search_wikipedia_py(query: str, max_results: int = 5) -> List[Dict[str, str]]:
    results = []
    try:
        encoded = urllib.parse.quote(query.strip())
        # First try full-text search
        url = f"https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch={encoded}&utf8=&format=json&srlimit={max_results}"
        req = urllib.request.Request(url, headers={"User-Agent": "MochiCompanion/1.0"})
        with urllib.request.urlopen(req, timeout=6.0) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
            hits = data.get("query", {}).get("search", [])
            for hit in hits:
                title = hit.get("title", "")
                snippet_raw = hit.get("snippet", "")
                snip = html_lib.unescape(re.sub(r'<[^>]+>', '', snippet_raw)).strip()
                if title:
                    wiki_url = f"https://en.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}"
                    results.append({
                        "title": title,
                        "url": wiki_url,
                        "snippet": snip,
                    })
    except Exception:
        pass

    if not results:
        try:
            encoded = urllib.parse.quote(query.strip())
            url = f"https://en.wikipedia.org/w/api.php?action=opensearch&search={encoded}&limit={max_results}&namespace=0&format=json"
            req = urllib.request.Request(url, headers={"User-Agent": "MochiCompanion/1.0"})
            with urllib.request.urlopen(req, timeout=6.0) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="ignore"))
                if isinstance(data, list) and len(data) >= 4:
                    titles = data[1] or []
                    snippets = data[2] or []
                    links = data[3] or []
                    for i in range(min(len(titles), len(links))):
                        results.append({
                            "title": titles[i],
                            "url": links[i],
                            "snippet": snippets[i] if i < len(snippets) else "",
                        })
        except Exception:
            pass
    return results

def fetch_web_page_py(url: str, max_chars: int = 3500) -> Dict[str, Any]:
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme.lower() not in ("http", "https"):
            return {
                "url": url,
                "title": url,
                "content": "Only http and https protocols are permitted",
                "length": 0,
                "status": 400,
            }
        host = (parsed.hostname or "").lower()
        if not host or host in ("localhost", "127.0.0.1", "::1") or host.startswith("127."):
            return {
                "url": url,
                "title": url,
                "content": "Requests to local host addresses are not allowed",
                "length": 0,
                "status": 400,
            }
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            },
        )
        with urllib.request.urlopen(req, timeout=12.0) as resp:
            raw_html = resp.read().decode("utf-8", errors="ignore")
            title_m = re.search(r"(?is)<title[^>]*>(.*?)</title>", raw_html)
            title = html_lib.unescape(title_m.group(1)).strip() if title_m else url

            no_scripts = re.sub(r"(?is)<(script|style|noscript|svg|header|footer|nav|aside)[^>]*>.*?</\1>", " ", raw_html)
            with_breaks = re.sub(r"(?i)<(br|p|div|h[1-6]|li|tr)[^>]*>", "\n", no_scripts)
            no_tags = re.sub(r"<[^>]+>", " ", with_breaks)
            decoded = html_lib.unescape(no_tags)

            s1 = re.sub(r"[ \t]+", " ", decoded)
            clean_text = re.sub(r"\n\s*\n+", "\n", s1).strip()

            if len(clean_text) > max_chars:
                clean_text = clean_text[:max_chars] + "... [content truncated]"

            return {
                "url": url,
                "title": title,
                "content": clean_text,
                "length": len(clean_text),
                "status": 200,
            }
    except Exception as e:
        return {
            "url": url,
            "title": url,
            "content": f"Failed to fetch {url}: {e}",
            "length": 0,
            "status": 500,
        }

@app.post("/api/web/search")
async def api_web_search(payload: dict):
    query = (payload.get("query") or "").strip()
    max_results = payload.get("max_results") or 5
    if not query:
        return {"query": "", "results": [], "source": "none"}

    lower = query.lower()
    if lower.startswith("weather in ") or lower.startswith("weather ") or lower.startswith("cuaca di ") or lower.startswith("cuaca "):
        city = query.replace("weather in ", "").replace("weather ", "").replace("cuaca di ", "").replace("cuaca ", "").strip()
        w = check_weather_py(city)
        if w:
            return {"query": query, "results": [w], "source": "weather"}

    # 1. News / latest / releases / cars / updates
    is_news = any(k in lower for k in [
        "latest", "news", "released", "release", "launch", "launched", "today", "yesterday",
        "update", "berita", "terbaru", "rilis", "mobil", "car", "honda", "toyota", "presiden"
    ])
    if is_news:
        news = search_google_news_py(query, max_results)
        if news:
            return {"query": query, "results": news, "source": "google_news"}

    # 2. Dining / places / venues
    is_places = any(k in lower for k in [
        "restaurant", "resto", "makan", "cafe", "kafe", "food", "hotel", "wisata",
        "kuliner", "dining", "place", "tempat", "bogor", "jakarta", "bandung", "bali"
    ])
    if is_places:
        news_places = search_google_news_py(query, max_results)
        osm_places = search_osm_places_py(query, max_results)
        combined = (news_places + osm_places)[:max_results]
        if combined:
            return {"query": query, "results": combined, "source": "places_and_news"}

    # 3. Google News general
    news = search_google_news_py(query, max_results)
    if news:
        return {"query": query, "results": news, "source": "google_news"}

    # 4. Bing with relevance verification
    results = search_bing_py(query, max_results)
    if results:
        return {"query": query, "results": results, "source": "bing"}

    # 5. Wikipedia full-text fallback
    wiki = search_wikipedia_py(query, max_results)
    return {"query": query, "results": wiki, "source": "wikipedia"}

@app.post("/api/web/fetch")
async def api_web_fetch(payload: dict):
    url = (payload.get("url") or "").strip()
    max_chars = payload.get("max_chars") or 3500
    if not url:
        return {"url": "", "title": "", "content": "No URL provided", "length": 0, "status": 400}
    return fetch_web_page_py(url, max_chars)

@app.get("/health")
def health():
    if not args.mock:
        check_lm_studio(args.lm_studio_url, args.model)
    return {
        "status": "ok",
        "model": args.model,
        "models": detected_models,
        "lm_studio_connected": lm_studio_available,
        "lm_studio_url": args.lm_studio_url,
    }

if __name__ == "__main__":
    if not args.mock:
        lm_studio_available = check_lm_studio(args.lm_studio_url, args.model)
        if lm_studio_available:
            print(f"[Mochi Server] Successfully hooked into LM Studio at {args.lm_studio_url} using '{args.model}'! 🚀")
        else:
            print(f"[Mochi Server] LM Studio not detected at {args.lm_studio_url}, running in companion mode.")

    print(f"[Mochi Server] Serving on ws://{args.host}:{args.port}")
    # Warm up Whisper in the background so the first spoken sentence is fast
    import threading
    threading.Thread(target=_get_whisper, daemon=True).start()
    try:
        uvicorn.run(app, host=args.host, port=args.port, log_level="info")
    except OSError as e:
        if getattr(e, "errno", None) == 48:
            print(f"\n❌ [Mochi Server Error] Port {args.port} is already in use.")
            print(f"Run this command to free port {args.port}:")
            print(f"  lsof -ti :{args.port} | xargs kill -9\n")
        else:
            raise
