# Real Human Avatar Assets (`/avatars/real`)

`RealisticHumanCanvas.svelte` renders a photorealistic human companion from transparent video loops (`.webm` with alpha) or still PNG fallbacks placed in this folder (`public/avatars/real/`).

> **Note:** Until at least `idle.webm` or `idle.png` is present here, selecting **Real Human** in the avatar picker shows a placeholder prompt.

## Supported Files

For each state below, the renderer first looks for `<name>.webm`, then falls back to `<name>.png`, and finally falls back to `idle` if a state-specific clip isn't present.

| File | State | Required? |
|---|---|---|
| `idle.webm` / `idle.png` | Standing relaxed, breathing, blinking | **Required** |
| `talking.webm` / `talking.png` | Speaking (activated dynamically by voice volume) | Recommended |
| `listening.webm` / `listening.png` | Attentive listening pose | Optional |
| `thinking.webm` / `thinking.png` | Thinking while waiting for LLM reply | Optional |
| `happy.webm` / `happy.png` | Excited mood / positive feedback | Optional |
| `sleepy.webm` / `sleepy.png` | Tired / low-energy mood | Optional |
| `dance.webm` / `dance.png` | Dance mode | Optional |
| `head_on_palm.webm` / `head_on_palm.png` | Daydreaming pose | Optional |
| `wave.webm` / `wave.png` | Greeting / petted reaction | Optional |
| `thumbnail.png` | Avatar picker card portrait | Optional |

## Recommended Video Spec

- **Resolution:** ~`512x900` portrait (matches the vertical companion stage)
- **Framing:** Full body visible head to shoes, feet anchored near the bottom edge (`object-position: 50% 100%`)
- **Length:** 4–6 second seamless loops
- **Frame rate:** 24–30 fps
- **Codec:** VP9 WebM with alpha transparency (`yuva420p`), no audio (`-an`)
- **Target file size:** ~1–3 MB per clip

## Asset Creation Pipeline

1. **Generate one consistent base image** (fictional character — do not use a real person's likeness without consent):
   > `full-body photo of a friendly young woman, standing relaxed facing camera, cozy casual outfit, soft studio lighting, entire body in frame head to shoes, plain solid light-grey background, photorealistic, 50mm, sharp focus`
2. **Remove the background** (e.g., `rembg`, BiRefNet, or remove.bg) to produce a clean PNG cutout.
3. **Generate clips from the SAME base image** using an image-to-video model (Kling, Veo, Runway, or Hailuo). Always include:
   `static camera, locked-off shot, subtle natural motion, same outfit, plain background`
4. **Remove the background per frame** (BiRefNet, `rembg`, or green-screen keying) into a PNG sequence `frames/%04d.png`.
5. **Encode VP9 WebM with alpha transparency:**
   ```bash
   ffmpeg -framerate 24 -i frames/%04d.png -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 1.5M -an idle.webm
   ```

## Per-Clip Motion Prompts

Append these to the locked-off camera & consistency prefix above:

- **`idle`:** `breathes softly, natural blinking, subtle weight shift, relaxed posture`
- **`talking`:** `talks warmly to camera, natural mouth movement, small expressive hand gestures`
- **`listening`:** `attentive expression, slight head tilt, gentle encouraging nods`
- **`thinking`:** `looks up thoughtfully, hand resting lightly on chin, pondering`
- **`happy`:** `warm bright smile, subtle joyful bounce, cheerful expression`
- **`sleepy`:** `relaxed drowsy expression, heavy eyelids, slow calm breathing`
- **`dance`:** `playful rhythmic sway, happy smile, lighthearted upper-body groove`
- **`head_on_palm`:** `relaxed daydreaming pose, chin resting on hand, gentle smile`
- **`wave`:** `friendly wave toward camera with a warm smile`
