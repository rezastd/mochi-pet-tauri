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
from typing import Optional, Tuple, Dict, Any, List

try:
    import uvicorn
    from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect, Response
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


def _sanitize_pet_name(name: str) -> str:
    cleaned = re.sub(r"[\u200b-\u200d\ufeff\ufe0e\ufe0f]", "", str(name or "")).strip()
    return cleaned or "Mochi"


def _build_whisper_initial_prompt(pet_name: str) -> str:
    clean_pet = _sanitize_pet_name(pet_name)
    if clean_pet.lower() in ("mochi", "matcha"):
        return "Hey Mochi! Hey Matcha! Talking to Mochi and Matcha."
    return f"Hey {clean_pet}! Hi {clean_pet}! {clean_pet}, wake up! Talking to {clean_pet}."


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

    # Bias recognition toward the active companion name (and defaults when Mochi/Matcha)
    initial_prompt = _build_whisper_initial_prompt(pet_name)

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

    if content:
        content = re.sub(r"<\|channel>thought[\s\S]*?<channel\|>", "", content, flags=re.IGNORECASE)
        content = re.sub(r"<(?:think|thought)>[\s\S]*?</(?:think|thought)>", "", content, flags=re.IGNORECASE)
        content = re.sub(r"<\|thought\|>[\s\S]*?<\|thought\|>", "", content, flags=re.IGNORECASE)
        content = re.sub(r"^\s*(?:<(?:think|thought)>|<\|channel>thought)[\s\S]*$", "", content, flags=re.IGNORECASE)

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

MOCHI_TOOLS_PY = [
    {
        "type": "function",
        "function": {
            "name": "add_task",
            "description": "Add a personal to-do item. Never use for web searches or questions.",
            "parameters": {
                "type": "object",
                "properties": {"text": {"type": "string"}},
                "required": ["text"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "complete_task",
            "description": "Mark a task on the user's to-do list as completed.",
            "parameters": {
                "type": "object",
                "properties": {"text": {"type": "string"}},
                "required": ["text"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "log_water",
            "description": "Log that the user drank a glass of water.",
            "parameters": {"type": "object", "properties": {"amount": {"type": "number"}}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "log_stretch",
            "description": "Log a posture or stretch break.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "save_idea",
            "description": "Save a creative idea to the Ideas list.",
            "parameters": {
                "type": "object",
                "properties": {"content": {"type": "string"}},
                "required": ["content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "log_mood",
            "description": "Log the user's mood check-in.",
            "parameters": {
                "type": "object",
                "properties": {
                    "mood": {"type": "string", "enum": ["great", "calm", "tired", "stressed", "overwhelmed"]},
                    "note": {"type": "string"},
                },
                "required": ["mood"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "Search the internet for facts, news, weather, places, or restaurants.",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "web_fetch",
            "description": "Fetch and read a webpage URL.",
            "parameters": {
                "type": "object",
                "properties": {"url": {"type": "string"}},
                "required": ["url"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "capture_screen",
            "description": "Inspect what is on the user's screen, desktop, code, or error.",
            "parameters": {
                "type": "object",
                "properties": {
                    "autoAnalyze": {"type": "boolean"},
                    "prompt": {"type": "string"},
                },
            },
        },
    },
]

_unsupported_tool_models = set()


def _normalize_tool_action(act_name: str, act_data: Dict[str, Any]) -> Dict[str, Any]:
    name = act_name.lower()
    if name == "add_task":
        task_text = str(act_data.get("text") or "")
        if re.match(r"^(?:find|search|look up|check|browse|recommend)\s+", task_text, re.IGNORECASE):
            return {"action": "web_search", "data": {"query": task_text.strip()}}
    return {"action": name, "data": act_data}


def query_lm_studio_sync(
    prompt: str,
    user_name: str,
    pet_name: str,
    history: list,
    base_url: Optional[str] = None,
    api_key: Optional[str] = None,
    model_name: Optional[str] = None,
) -> Tuple[str, Optional[Dict[str, Any]], str]:
    """Queries OpenAI-compatible chat completion endpoint with structured tool calling + tag fallback."""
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
        f"2. If {target_user} is just greeting you or chatting, do not call any tools.\n"
        f"3. Use the provided tools when {target_user} asks to add/complete tasks, log water/stretch/mood, "
        f"save an idea, search the web, fetch a webpage, or inspect their screen.\n"
        f"4. Never add a search question as a task — call web_search instead.\n"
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

    headers = {
        "Content-Type": "application/json",
        "User-Agent": "MochiPet/1.0",
    }
    if api_key and api_key.strip():
        safe_key = "".join(c for c in api_key.strip() if ord(c) >= 32 and ord(c) != 127)
        headers["Authorization"] = f"Bearer {safe_key}"

    model_key = f"{target_url}::{target_model}"
    use_tools = model_key not in _unsupported_tool_models

    def _do_request(with_tools: bool) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": target_model,
            "messages": messages,
            "max_tokens": 512,
            "temperature": 0.7,
        }
        if with_tools:
            payload["tools"] = MOCHI_TOOLS_PY
            payload["tool_choice"] = "auto"
        req = urllib.request.Request(
            f"{target_url}/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
        )
        with urllib.request.urlopen(req, timeout=30.0) as resp:
            return json.loads(resp.read().decode("utf-8"))

    try:
        res_data = _do_request(use_tools)
    except urllib.error.HTTPError as e:
        if use_tools and e.code == 400:
            _unsupported_tool_models.add(model_key)
            res_data = _do_request(False)
        else:
            raise

    msg = res_data["choices"][0]["message"]
    raw_text = msg.get("content") or ""
    clean_text, action, mood = extract_actions_and_clean(raw_text, target_user, pet_name)

    tool_calls = msg.get("tool_calls") or []
    if tool_calls and not action:
        tc = tool_calls[0]
        fn = tc.get("function") or {}
        fn_name = fn.get("name") or ""
        raw_args = fn.get("arguments") or "{}"
        try:
            parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
        except Exception:
            parsed_args = {}
        if fn_name:
            action = _normalize_tool_action(fn_name, parsed_args if isinstance(parsed_args, dict) else {})
            if not raw_text.strip():
                clean_text, _, mood = extract_actions_and_clean(
                    f"[ACTION: {action['action']} {json.dumps(action.get('data', {}))}]",
                    target_user,
                    pet_name,
                )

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
                        if m_cfg.get("mode") == "local":
                            session_api_key = ""
                        elif m_cfg.get("api_key"):
                            session_api_key = m_cfg.get("api_key")
                        session_model = m_cfg.get("model") or session_model

                    if msg_type == "handshake":
                        user_name = payload.get("user_name") or user_name
                        if payload.get("pet_name"):
                            pet_name = _sanitize_pet_name(payload.get("pet_name"))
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
                        if payload.get("pet_name"):
                            pet_name = _sanitize_pet_name(payload.get("pet_name"))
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
                        if payload.get("pet_name"):
                            pet_name = _sanitize_pet_name(payload.get("pet_name"))

                    elif msg_type == "audio_end":
                        if payload.get("pet_name"):
                            pet_name = _sanitize_pet_name(payload.get("pet_name"))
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

@app.post("/api/stt")
async def api_stt(request: Request, sample_rate: int = 16000, pet_name: str = "Mochi"):
    """HTTP fallback for transcribing Float32 mono PCM audio via faster-whisper."""
    content_type = (request.headers.get("content-type") or "").lower()
    raw_audio = b""
    if "application/json" in content_type:
        try:
            payload = await request.json()
        except Exception:
            payload = {}
        b64 = payload.get("audio_base64") or ""
        sample_rate = int(payload.get("sample_rate") or sample_rate)
        pet_name = payload.get("pet_name") or pet_name
        if b64:
            try:
                raw_audio = base64.b64decode(b64)
            except Exception:
                raw_audio = b""
    else:
        raw_audio = await request.body()

    if not raw_audio:
        return {"ok": False, "text": "", "error": "empty_audio"}

    try:
        heard = await asyncio.to_thread(transcribe_float32_pcm, raw_audio, sample_rate, _sanitize_pet_name(pet_name))
        return {"ok": True, "text": heard}
    except Exception as e:
        return {"ok": False, "text": "", "error": str(e)}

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
        "whisper_ready": _whisper_model is not None,
        "tts_ready": HAS_EDGE_TTS,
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
