<script lang="ts">
  import { profileStore } from '../../lib/profile';
  import { mood } from '../../lib/mood';
  import { speakText } from '../../lib/audio';
  import {
    searchAndSynthesizeAnswer,
    fetchAndSummarizePage,
    type WebSearchResponse,
    type WebFetchResult,
  } from '../../lib/webSearch';

  let webInput = '';
  let isWebSearching = false;
  let isWebFetching = false;
  let webSearchResponse: WebSearchResponse | null = null;
  let webFetchResult: WebFetchResult | null = null;
  let webSynthesizedReply = '';
  let webSummaryResult = '';

  async function handleWebSearchAction(customQuery?: string) {
    const q = (customQuery || webInput).trim();
    if (!q) return;
    if (q.startsWith('http://') || q.startsWith('https://')) {
      handleWebFetchAction(q);
      return;
    }
    webInput = q;
    isWebSearching = true;
    webFetchResult = null;
    webSummaryResult = '';
    webSynthesizedReply = `Searching the live web for "${q}"... 🌐`;
    mood.setExcited();

    try {
      const res = await searchAndSynthesizeAnswer(q, $profileStore.petName, $profileStore.userName);
      webSearchResponse = res.searchResponse;
      webSynthesizedReply = res.replyText;
      speakText(res.replyText);
      mood.setHappy();
    } catch (err) {
      console.warn('Web search error:', err);
      webSynthesizedReply = 'Could not reach search engine right now.';
    } finally {
      isWebSearching = false;
    }
  }

  async function handleWebFetchAction(customUrl?: string) {
    const u = (customUrl || webInput).trim();
    if (!u) return;
    webInput = u;
    isWebFetching = true;
    webSearchResponse = null;
    webSynthesizedReply = '';
    webSummaryResult = `Fetching and reading webpage at ${u}... 🌐`;
    mood.setExcited();

    try {
      const res = await fetchAndSummarizePage(u, $profileStore.petName, $profileStore.userName);
      webFetchResult = res.fetchResult;
      webSummaryResult = res.summary;
      speakText(res.summary);
      mood.setHappy();
    } catch (err) {
      console.warn('Web fetch error:', err);
      webSummaryResult = 'Could not fetch webpage.';
    } finally {
      isWebFetching = false;
    }
  }

  async function handleSummarizeResult(url: string) {
    isWebFetching = true;
    webSummaryResult = `Reading ${url}... 🌐`;
    mood.setExcited();
    try {
      const res = await fetchAndSummarizePage(url, $profileStore.petName, $profileStore.userName);
      webFetchResult = res.fetchResult;
      webSummaryResult = res.summary;
      speakText(res.summary);
      mood.setHappy();
    } catch {
      webSummaryResult = 'Could not summarize page.';
    } finally {
      isWebFetching = false;
    }
  }
</script>

<div class="tab-pane">
  <div class="web-hero">
    <div class="web-icon">🌐</div>
    <div class="web-hero-text">
      <span class="web-hero-title">Live Internet & Web Access</span>
      <span class="web-hero-desc">Search the live web or fetch and read any URL with {$profileStore.petName}!</span>
    </div>
  </div>

  <div class="input-card">
    <input
      type="text"
      bind:value={webInput}
      placeholder="Search query (e.g. latest tech news) or URL..."
      class="clean-input"
      on:keydown={(e) => e.key === 'Enter' && handleWebSearchAction()}
    />
    <div class="input-actions">
      <button
        class="btn-sm primary"
        on:click={() => handleWebSearchAction()}
        disabled={isWebSearching || isWebFetching}
      >
        {isWebSearching ? 'Searching...' : '🔍 Search'}
      </button>
      <button
        class="btn-sm"
        on:click={() => handleWebFetchAction()}
        disabled={isWebSearching || isWebFetching}
        title="Fetch and extract readable text from URL"
      >
        {isWebFetching ? 'Reading...' : '📄 Fetch URL'}
      </button>
    </div>
  </div>

  <div class="prompt-chips" style="margin-bottom: 4px;">
    <span class="chip-label">Quick:</span>
    <button class="prompt-chip" on:click={() => handleWebSearchAction('latest AI tech news')}>🤖 AI News</button>
    <button class="prompt-chip" on:click={() => handleWebSearchAction('weather today')}>⛅ Weather</button>
    <button class="prompt-chip" on:click={() => handleWebSearchAction('what is Svelte 5 runes')}>⚡ Svelte 5</button>
    <button class="prompt-chip" on:click={() => handleWebFetchAction('https://news.ycombinator.com')}>📰 HackerNews</button>
  </div>

  {#if webSynthesizedReply}
    <div class="spark-result-card" style="margin-bottom: 8px;">
      <div class="spark-label">✨ {$profileStore.petName}'s Web Insight:</div>
      <p class="spark-text">{webSynthesizedReply}</p>
      <div class="spark-actions">
        <button class="btn-sm" on:click={() => speakText(webSynthesizedReply)}>🔊 Speak Again</button>
      </div>
    </div>
  {/if}

  {#if webFetchResult}
    <div class="fetch-result-card">
      <div class="fetch-header">
        <span class="fetch-title">{webFetchResult.title}</span>
        <span class="badge-pill">{webFetchResult.length} chars</span>
      </div>
      {#if webSummaryResult}
        <div class="fetch-summary-box">
          <strong>📝 Summary:</strong>
          <p>{webSummaryResult}</p>
        </div>
      {/if}
      <div class="fetch-preview-box">
        <pre>{webFetchResult.content.slice(0, 800)}{webFetchResult.content.length > 800 ? '...' : ''}</pre>
      </div>
      <div class="card-actions" style="margin-top: 6px;">
        <button class="btn-sm primary" on:click={() => webFetchResult && handleSummarizeResult(webFetchResult.url)}>
          💬 Re-summarize with {$profileStore.petName}
        </button>
        <a href={webFetchResult.url} target="_blank" rel="noreferrer" class="link-btn" style="font-size: 11px;">
          Open in Browser ↗
        </a>
      </div>
    </div>
  {/if}

  {#if webSearchResponse}
    <div class="search-results-container">
      <div class="search-meta-bar">
        <span>Results for "<strong>{webSearchResponse.query}</strong>"</span>
        <span class="badge-pill source-pill">Engine: {webSearchResponse.source}</span>
      </div>

      {#if webSearchResponse.results.length === 0}
        <div class="empty-state">No web results found for this search.</div>
      {:else}
        <div class="items-list">
          {#each webSearchResponse.results as item}
            <div class="search-item-card">
              <div class="item-header">
                <a href={item.url} target="_blank" rel="noreferrer" class="search-item-title">
                  {item.title} ↗
                </a>
              </div>
              <p class="search-item-snippet">{item.snippet}</p>
              <div class="search-item-actions">
                <button
                  class="btn-xs"
                  on:click={() => handleSummarizeResult(item.url)}
                  title="Fetch and summarize this page with Mochi"
                >
                  📄 Read & Summarize
                </button>
                <span class="search-item-domain">
                  {item.url.replace(/^https?:\/\//, '').split('/')[0]}
                </span>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>
