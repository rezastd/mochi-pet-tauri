import { profileStore } from './profile';
import { queryLMStudioBackend, safeUserName } from './lmStudio';

export interface WebSearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchResponse {
  query: string;
  results: WebSearchResultItem[];
  source: string;
}

export interface WebFetchResult {
  url: string;
  title: string;
  content: string;
  length: number;
  status: number;
}

const MOCHI_SERVER_HTTP = 'http://localhost:8765';

/**
 * Searches the web using Tauri Rust backend, Python server, or Wikipedia fallback.
 * Zero API keys required by default!
 */
export async function performWebSearch(
  query: string,
  options?: {
    maxResults?: number;
    engine?: 'bing' | 'wikipedia' | 'news' | 'google_news' | 'auto';
    apiKey?: string;
  }
): Promise<WebSearchResponse> {
  const q = (query || '').trim();
  if (!q) {
    return { query: '', results: [], source: 'none' };
  }

  const maxResults = options?.maxResults ?? 5;
  const profile = profileStore.getSnapshot();
  const apiKey = options?.apiKey ?? profile.tavilyApiKey ?? '';
  const engine = options?.engine ?? (profile.defaultSearchEngine || 'auto');

  // 1. Try Tauri Rust backend (zero CORS, native curl, super fast)
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const res = await invoke<WebSearchResponse>('web_search', {
      query: q,
      maxResults,
      engine: engine === 'auto' ? null : engine,
      apiKey: apiKey || null,
    });
    if (res && Array.isArray(res.results) && res.results.length > 0) {
      return res;
    }
  } catch (err) {
    // console.debug('Tauri web_search not available or failed, falling back:', err);
  }

  // 2. Try Mochi Python Server (/api/web/search)
  try {
    const resp = await fetch(`${MOCHI_SERVER_HTTP}/api/web/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: q,
        max_results: maxResults,
      }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data && Array.isArray(data.results) && data.results.length > 0) {
        return data;
      }
    }
  } catch (err) {
    // console.debug('Mochi server web search unavailable, falling back:', err);
  }

  // 3. Browser direct Wikipedia full-text fallback
  try {
    const encoded = encodeURIComponent(q);
    const wikiFulltextUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&utf8=&format=json&origin=*&srlimit=${maxResults}`;
    const resp = await fetch(wikiFulltextUrl);
    if (resp.ok) {
      const data = await resp.json();
      const hits = data?.query?.search || [];
      if (Array.isArray(hits) && hits.length > 0) {
        const results: WebSearchResultItem[] = hits.map((h: any) => ({
          title: h.title || '',
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent((h.title || '').replace(/ /g, '_'))}`,
          snippet: (h.snippet || '').replace(/<[^>]+>/g, '').trim(),
        })).filter((r: WebSearchResultItem) => Boolean(r.title));

        if (results.length > 0) {
          return { query: q, results, source: 'wikipedia_fulltext_browser' };
        }
      }
    }

    // Secondary browser fallback: OpenSearch
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encoded}&limit=${maxResults}&namespace=0&format=json&origin=*`;
    const resp2 = await fetch(wikiUrl);
    if (resp2.ok) {
      const data = await resp2.json();
      if (Array.isArray(data) && data.length >= 4) {
        const titles: string[] = data[1] || [];
        const snippets: string[] = data[2] || [];
        const links: string[] = data[3] || [];
        const results: WebSearchResultItem[] = [];
        for (let i = 0; i < Math.min(titles.length, links.length); i++) {
          results.push({
            title: titles[i],
            url: links[i],
            snippet: snippets[i] || '',
          });
        }
        if (results.length > 0) {
          return { query: q, results, source: 'wikipedia_browser' };
        }
      }
    }
  } catch (err) {
    console.warn('Browser Wikipedia search fallback failed:', err);
  }

  return {
    query: q,
    results: [],
    source: 'empty',
  };
}

/**
 * Fetches any webpage or URL, strips tags/scripts/ads, and returns clean readable text.
 */
export async function performWebFetch(
  url: string,
  options?: { maxChars?: number }
): Promise<WebFetchResult> {
  const targetUrl = (url || '').trim();
  if (!targetUrl) {
    return {
      url: '',
      title: 'Empty URL',
      content: 'No URL provided.',
      length: 0,
      status: 400,
    };
  }

  const maxChars = options?.maxChars ?? 3500;

  // 1. Try Tauri Rust backend
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const res = await invoke<WebFetchResult>('web_fetch', {
      url: targetUrl,
      maxChars,
    });
    if (res && res.content) {
      return res;
    }
  } catch (err) {
    // console.debug('Tauri web_fetch fallback:', err);
  }

  // 2. Try Mochi Python Server
  try {
    const resp = await fetch(`${MOCHI_SERVER_HTTP}/api/web/fetch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: targetUrl,
        max_chars: maxChars,
      }),
    });
    if (resp.ok) {
      return await resp.json();
    }
  } catch (err) {
    // console.debug('Python web fetch failed:', err);
  }

  return {
    url: targetUrl,
    title: targetUrl,
    content: `Could not fetch ${targetUrl}. Check that the URL is accessible.`,
    length: 0,
    status: 500,
  };
}

/**
 * Searches the web and asks the LLM to synthesize an empathetic, fresh answer with sources.
 */
export async function searchAndSynthesizeAnswer(
  query: string,
  petName: string,
  userName: string
): Promise<{ replyText: string; searchResponse: WebSearchResponse }> {
  const targetUser = safeUserName(userName, petName);
  const searchRes = await performWebSearch(query);

  if (searchRes.results.length === 0) {
    return {
      replyText: `I searched the web for "${query}", ${targetUser}, but couldn't find any clear results right now! 🌐`,
      searchResponse: searchRes,
    };
  }

  // If weather result
  if (searchRes.source === 'weather' && searchRes.results[0]) {
    const w = searchRes.results[0];
    return {
      replyText: `Here is the current weather, ${targetUser}: ${w.snippet} ⛅`,
      searchResponse: searchRes,
    };
  }

  // Build compact context from top search snippets
  const snippetList = searchRes.results
    .slice(0, 4)
    .map((r, i) => `[${i + 1}] ${r.title}\n${r.snippet}`)
    .join('\n\n');

  const sysPrompt = `Your name is ${petName}, a sweet and smart desktop companion for ${targetUser}.
You just searched the internet for ${targetUser}.
Use the provided fresh web results to answer ${targetUser}'s inquiry in 1 to 2 cheerful, concise sentences.
Do NOT make up facts. Address the human as ${targetUser}.`;

  const prompt = `Inquiry: "${query}"\n\nLive Web Search Results:\n${snippetList}\n\nPlease give ${targetUser} a concise, helpful 1-2 sentence answer based on these web results!`;

  const llmRes = await queryLMStudioBackend(prompt, petName, targetUser, sysPrompt, 120);

  if (llmRes.ok && llmRes.text) {
    return {
      replyText: llmRes.text,
      searchResponse: searchRes,
    };
  }

  // Fallback if LLM is offline: summarize top snippet
  const top = searchRes.results[0];
  const summary = top.snippet || top.title;
  return {
    replyText: `According to ${top.title}, "${summary.slice(0, 180)}...", ${targetUser}! 🌐`,
    searchResponse: searchRes,
  };
}

/**
 * Fetches a webpage and asks the LLM to summarize it into key takeaways.
 */
export async function fetchAndSummarizePage(
  url: string,
  petName: string,
  userName: string
): Promise<{ summary: string; fetchResult: WebFetchResult }> {
  const targetUser = safeUserName(userName, petName);
  const fetchRes = await performWebFetch(url, { maxChars: 3000 });

  if (fetchRes.status !== 200 || !fetchRes.content || fetchRes.content.startsWith('Could not fetch')) {
    return {
      summary: `I couldn't read the page at ${url}, ${targetUser}. It may be private or protected!`,
      fetchResult: fetchRes,
    };
  }

  const sysPrompt = `Your name is ${petName}, a cute and helpful desktop companion for ${targetUser}.
Summarize the webpage content for ${targetUser} in 2 concise, clear bullet points or sentences.`;

  const prompt = `Webpage Title: "${fetchRes.title}"\nURL: ${fetchRes.url}\n\nContent:\n${fetchRes.content.slice(0, 2500)}\n\nPlease summarize the key points for ${targetUser}:`;

  const llmRes = await queryLMStudioBackend(prompt, petName, targetUser, sysPrompt, 140);

  if (llmRes.ok && llmRes.text) {
    return {
      summary: llmRes.text,
      fetchResult: fetchRes,
    };
  }

  return {
    summary: `Read "${fetchRes.title}" (${fetchRes.length} characters)! ${fetchRes.content.slice(0, 150)}...`,
    fetchResult: fetchRes,
  };
}
