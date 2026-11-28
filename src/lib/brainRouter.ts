import { executeAssistantAction } from './assistant';
import { fixSelfAddressing } from './lmStudio';
import { parseLegacyActionTags, type ModelAction } from './tools';

export interface BrainActionCallbacks {
  petName: string;
  userName: string;
  onStatus: (text: string) => void;
  onWebSearch: (query: string) => void;
  onWebFetch: (url: string) => void;
  onCaptureScreen: (interactive: boolean, prompt?: string) => void;
  onOpenMoodCheckin: () => void;
  onStartDance: () => void;
  onStopDance: () => void;
  onHeadOnPalm: () => void;
}

/**
 * Executes a structured model action (from tool_calls or legacy [ACTION: ...] tags).
 * Returns true if the action handled the turn completely (e.g. web search, screen capture, dance).
 */
export function dispatchSingleModelAction(
  act: ModelAction,
  fallbackPrompt: string,
  cb: BrainActionCallbacks
): boolean {
  const name = act.action.toLowerCase();
  const data = act.data ?? {};

  if (name === 'open_mood_checkin') {
    cb.onOpenMoodCheckin();
    return true;
  }
  if (name === 'web_search') {
    const q = typeof data === 'string' ? data : data?.query || fallbackPrompt;
    if (q) {
      cb.onWebSearch(q);
      return true;
    }
    return false;
  }
  if (name === 'web_fetch') {
    const u = typeof data === 'string' ? data : data?.url || '';
    if (u) {
      cb.onWebFetch(u);
      return true;
    }
    return false;
  }
  if (name === 'start_dance') {
    cb.onStartDance();
    return true;
  }
  if (name === 'stop_dance') {
    cb.onStopDance();
    return true;
  }
  if (name === 'head_on_palm') {
    cb.onHeadOnPalm();
    return true;
  }
  if (name === 'capture_screen') {
    const inter = Boolean(data?.interactive ?? false);
    const prompt = data?.prompt || fallbackPrompt;
    const auto = data?.autoAnalyze !== undefined ? Boolean(data.autoAnalyze) : true;
    cb.onCaptureScreen(inter, auto ? prompt : undefined);
    return true;
  }
  if (name === 'add_task') {
    const taskText = typeof data === 'string' ? data : data?.text || '';
    if (/^(?:find|search|look up|check|browse|recommend)\s+/i.test(taskText)) {
      cb.onWebSearch(taskText);
      return true;
    }
  }

  const res = executeAssistantAction(name, data);
  if (res.message) {
    cb.onStatus(fixSelfAddressing(res.message, cb.petName, cb.userName));
  }
  return false;
}

/**
 * Shared action dispatcher for both structured `tool_calls` and legacy `[ACTION: ...]` text responses.
 */
export function dispatchModelTurnActions(
  actions: ModelAction[] | undefined,
  rawText: string,
  fallbackPrompt: string,
  cb: BrainActionCallbacks
): boolean {
  const list = actions && actions.length > 0 ? actions : parseLegacyActionTags(rawText);
  let handledTurn = false;
  for (const act of list) {
    if (dispatchSingleModelAction(act, fallbackPrompt, cb)) {
      handledTurn = true;
    }
  }
  return handledTurn;
}
