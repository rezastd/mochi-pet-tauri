/**
 * Acoustic Echo Guard & Duplicate Utterance Filter
 * Prevents Mochi from hearing and responding to its own synthesized speech.
 */
export class EchoGuard {
  public lastCompanionSpokeTime = 0;
  public lastHandledTranscript = '';
  public lastTranscriptTime = 0;
  public lastAcceptedWebSpeechAt = 0;
  private recentUtterances: { text: string; at: number }[] = [];

  public resetLastSpokeTime() {
    this.lastCompanionSpokeTime = 0;
  }

  public markSpeakingStarted() {
    this.lastCompanionSpokeTime = Date.now();
  }

  public markSpeakingEnded() {
    this.lastCompanionSpokeTime = Date.now();
  }

  public recordUtterance(text: string) {
    const now = Date.now();
    this.lastCompanionSpokeTime = now;
    const clean = text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean) {
      this.recentUtterances = [
        ...this.recentUtterances.filter((u) => now - u.at < 10000),
        { text: clean, at: now },
      ].slice(-10);
    }
  }

  public isInReverberationCooldown(cooldownMs = 350): boolean {
    return Date.now() - this.lastCompanionSpokeTime < cooldownMs;
  }

  public isEchoOfCompanion(transcript: string, speakingNow: boolean): boolean {
    const now = Date.now();
    if (!speakingNow && now - this.lastCompanionSpokeTime > 1200) {
      return false;
    }

    const cleanUser = transcript.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanUser) return true;

    const userWords = cleanUser.split(/\s+/).filter(Boolean);
    if (userWords.length === 0) return true;

    for (const item of this.recentUtterances) {
      if (now - item.at > 3000 && !speakingNow) continue;
      const mochiUtterance = item.text;

      if (cleanUser === mochiUtterance) {
        return true;
      }

      if (speakingNow) {
        if (mochiUtterance.includes(cleanUser) || cleanUser.includes(mochiUtterance)) {
          return true;
        }
        const mochiWords = new Set(mochiUtterance.split(/\s+/).filter(Boolean));
        let matchCount = 0;
        for (const w of userWords) {
          if (mochiWords.has(w)) matchCount++;
        }
        const overlap = matchCount / Math.max(userWords.length, 1);
        if (overlap >= 0.75 && userWords.length >= 3) {
          return true;
        }
      } else if (userWords.length >= 4 && mochiUtterance.includes(cleanUser)) {
        return true;
      }
    }
    return false;
  }

  public isRapidDuplicate(text: string, isAwake: boolean, hasWakeWord: boolean): boolean {
    const now = Date.now();
    const isDup =
      text.toLowerCase() === this.lastHandledTranscript.toLowerCase() &&
      now - this.lastTranscriptTime < 2000;
    return isDup && (isAwake || !hasWakeWord);
  }

  public recordAccepted(text: string, source: 'webspeech' | 'whisper' | 'text' = 'text') {
    const now = Date.now();
    this.lastHandledTranscript = text;
    this.lastTranscriptTime = now;
    if (source === 'webspeech') {
      this.lastAcceptedWebSpeechAt = now;
    }
  }
}
