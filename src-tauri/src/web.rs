use crate::cmd_util::new_hidden_command;
use regex::Regex;
use std::sync::LazyLock;

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct SearchResultItem {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct SearchResponse {
    pub query: String,
    pub results: Vec<SearchResultItem>,
    pub source: String,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct WebFetchResult {
    pub url: String,
    pub title: String,
    pub content: String,
    pub length: usize,
    pub status: u16,
}

static RE_NUM_ENTITY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"&#(\d+);").expect("valid regex"));
static RE_HEX_ENTITY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)&#x([0-9a-f]+);").expect("valid regex"));
static RE_TITLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<title[^>]*>(.*?)</title>").expect("valid regex"));
static RE_REMOVE_BLOCKS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<(script|style|noscript|svg|header|footer|nav|aside)[^>]*>[\s\S]*?</(script|style|noscript|svg|header|footer|nav|aside)>")
        .expect("valid regex")
});
static RE_BLOCK_TAGS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)<(br|p|div|h[1-6]|li|tr)[^>]*>").expect("valid regex"));
static RE_ALL_TAGS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"<[^>]+>").expect("valid regex"));
static RE_SPACES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[ \t]+").expect("valid regex"));
static RE_NEWLINES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\n\s*\n+").expect("valid regex"));
static RE_WHITESPACE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s+").expect("valid regex"));

static RE_BING_ALGO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<li class=\x22b_algo\x22[^>]*>(.*?)</li>").expect("valid regex"));
static RE_BING_H2: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?is)<h2><a[^>]+href="([^"]+)"[^>]*>(.*?)</a></h2>"#).expect("valid regex"));
static RE_BING_CAPTION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?is)<div class="b_caption"><p[^>]*>(.*?)</p>"#).expect("valid regex"));

static RE_CLEAN_PREFIX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:find|search|look up|show me|tell me|can you find)\s+").expect("valid regex")
});
static RE_ADJ: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(fancy|best|top|recommended|good)\b").expect("valid regex"));
static RE_OSM_CLEAN_PREFIX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^(?:find|search|recommend|look up)\s+").expect("valid regex"));
static RE_OSM_ADJ: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(fancy|best|top|fine dining)\b").expect("valid regex"));

static RE_RSS_ITEM: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<item>([\s\S]*?)</item>").expect("valid regex"));
static RE_RSS_TITLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<title>([\s\S]*?)</title>").expect("valid regex"));
static RE_RSS_LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<link>([\s\S]*?)</link>").expect("valid regex"));
static RE_RSS_PUBDATE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<pubDate>([\s\S]*?)</pubDate>").expect("valid regex"));
static RE_RSS_DESC: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<description>([\s\S]*?)</description>").expect("valid regex"));

pub fn decode_html_entities(input: &str) -> String {
    let mut s = input
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .replace("&ndash;", "–")
        .replace("&mdash;", "—")
        .replace("&hellip;", "…");

    s = RE_NUM_ENTITY
        .replace_all(&s, |caps: &regex::Captures| {
            if let Ok(code) = caps[1].parse::<u32>() {
                if let Some(ch) = char::from_u32(code) {
                    return ch.to_string();
                }
            }
            caps[0].to_string()
        })
        .to_string();

    s = RE_HEX_ENTITY
        .replace_all(&s, |caps: &regex::Captures| {
            if let Ok(code) = u32::from_str_radix(&caps[1], 16) {
                if let Some(ch) = char::from_u32(code) {
                    return ch.to_string();
                }
            }
            caps[0].to_string()
        })
        .to_string();

    s
}

pub fn html_to_clean_text(html: &str, max_chars: usize) -> (String, String) {
    let title = if let Some(cap) = RE_TITLE.captures(html) {
        decode_html_entities(&cap[1]).trim().to_string()
    } else {
        String::new()
    };

    let no_scripts = RE_REMOVE_BLOCKS.replace_all(html, " ");
    let with_breaks = RE_BLOCK_TAGS.replace_all(&no_scripts, "\n");
    let no_tags = RE_ALL_TAGS.replace_all(&with_breaks, " ");
    let decoded = decode_html_entities(&no_tags);

    let s1 = RE_SPACES.replace_all(&decoded, " ");
    let mut clean_text = RE_NEWLINES.replace_all(&s1, "\n").trim().to_string();

    if clean_text.chars().count() > max_chars {
        let truncated: String = clean_text.chars().take(max_chars).collect();
        clean_text = format!("{}... [content truncated]", truncated);
    }

    (title, clean_text)
}

pub fn decode_bing_url(raw_url: &str) -> String {
    if let Ok(parsed) = url::Url::parse(raw_url) {
        for (k, v) in parsed.query_pairs() {
            if k == "u" && v.starts_with("a1") {
                let b64_str = &v[2..];
                use base64::Engine;
                let engine = base64::engine::general_purpose::URL_SAFE;
                let mut padded = b64_str.to_string();
                while padded.len() % 4 != 0 {
                    padded.push('=');
                }
                if let Ok(decoded_bytes) = engine.decode(&padded) {
                    if let Ok(decoded_str) = String::from_utf8(decoded_bytes) {
                        return decoded_str;
                    }
                }
            }
        }
    }
    raw_url.to_string()
}

fn is_result_relevant(query: &str, title: &str, snippet: &str) -> bool {
    let q_lower = query.to_lowercase();
    let text = format!("{} {}", title, snippet).to_lowercase();

    let stop_words: std::collections::HashSet<&str> = [
        "the", "a", "an", "is", "are", "was", "were", "in", "on", "at", "for", "to", "of",
        "and", "or", "from", "with", "by", "what", "where", "who", "when", "how", "find",
        "search", "me", "some", "can", "you", "please", "help", "about", "di", "yang",
        "dan", "ke", "dari", "ini", "itu", "ada", "untuk", "pada", "adalah",
    ]
    .iter()
    .cloned()
    .collect();

    let tokens: Vec<&str> = q_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| t.len() >= 3 && !stop_words.contains(t))
        .collect();

    if tokens.is_empty() {
        return true;
    }

    tokens.iter().any(|&token| text.contains(token))
}

fn search_bing_html(query: &str, max_results: usize) -> Result<Vec<SearchResultItem>, String> {
    let encoded_query = url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>();
    let url = format!("https://www.bing.com/search?q={}&setlang=en", encoded_query);

    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("10")
        .arg("-A")
        .arg("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
        .arg("-H")
        .arg("Accept-Language: en-US,en;q=0.9")
        .arg("--")
        .arg(&url)
        .output()
        .map_err(|e| e.to_string())?;

    if !output.status.success() {
        return Err("Curl request to search engine failed".to_string());
    }

    let body = String::from_utf8_lossy(&output.stdout).to_string();

    let mut results = Vec::new();
    for cap in RE_BING_ALGO.captures_iter(&body) {
        if results.len() >= max_results {
            break;
        }
        let block = &cap[1];
        if let Some(h2_cap) = RE_BING_H2.captures(block) {
            let raw_link = &h2_cap[1];
            let unescaped_link = decode_html_entities(raw_link);
            let clean_link = decode_bing_url(&unescaped_link);
            let raw_title = &h2_cap[2];
            let clean_title = decode_html_entities(&RE_ALL_TAGS.replace_all(raw_title, ""));

            let clean_snippet = if let Some(cap_c) = RE_BING_CAPTION.captures(block) {
                decode_html_entities(&RE_ALL_TAGS.replace_all(&cap_c[1], ""))
            } else {
                String::new()
            };

            let t_trim = clean_title.trim();
            if !t_trim.is_empty() && is_result_relevant(query, t_trim, &clean_snippet) {
                results.push(SearchResultItem {
                    title: t_trim.to_string(),
                    url: clean_link,
                    snippet: clean_snippet.trim().to_string(),
                });
            }
        }
    }

    Ok(results)
}

fn search_google_news(query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let clean_q = RE_CLEAN_PREFIX.replace(query.trim(), "").to_string();

    let mut queries_to_try = vec![clean_q.clone()];
    let alt = RE_ADJ.replace_all(&clean_q, "").to_string();
    let alt_clean = RE_WHITESPACE.replace_all(&alt, " ").trim().to_string();
    if !alt_clean.is_empty() && !alt_clean.eq_ignore_ascii_case(&clean_q) {
        queries_to_try.push(alt_clean);
    }

    let mut results = Vec::new();
    let mut seen_titles = std::collections::HashSet::new();

    for q_try in queries_to_try {
        let locales = [("en-US", "US", "US:en"), ("id", "ID", "ID:id")];
        for (hl, gl, ceid) in locales {
            let encoded = url::form_urlencoded::byte_serialize(q_try.as_bytes()).collect::<String>();
            let url = format!(
                "https://news.google.com/rss/search?q={}&hl={}&gl={}&ceid={}",
                encoded, hl, gl, ceid
            );

            let output = new_hidden_command("curl")
                .arg("-s")
                .arg("-L")
                .arg("--proto")
                .arg("=http,https")
                .arg("--max-time")
                .arg("5")
                .arg("-A")
                .arg("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36")
                .arg("--")
                .arg(&url)
                .output();

            if let Ok(out) = output {
                if out.status.success() {
                    let xml = String::from_utf8_lossy(&out.stdout).to_string();
                    for cap in RE_RSS_ITEM.captures_iter(&xml) {
                        let block = &cap[1];
                        let title_raw = RE_RSS_TITLE
                            .captures(block)
                            .and_then(|c| c.get(1))
                            .map(|m| m.as_str().trim())
                            .unwrap_or("");
                        let link_raw = RE_RSS_LINK
                            .captures(block)
                            .and_then(|c| c.get(1))
                            .map(|m| m.as_str().trim())
                            .unwrap_or("");
                        let date_raw = RE_RSS_PUBDATE
                            .captures(block)
                            .and_then(|c| c.get(1))
                            .map(|m| m.as_str().trim())
                            .unwrap_or("");
                        let desc_raw = RE_RSS_DESC
                            .captures(block)
                            .and_then(|c| c.get(1))
                            .map(|m| m.as_str().trim())
                            .unwrap_or("");

                        let title = decode_html_entities(title_raw);
                        let title_clean = RE_ALL_TAGS.replace_all(&title, "").trim().to_string();

                        if !title_clean.is_empty() && seen_titles.insert(title_clean.clone()) {
                            let desc_decoded = decode_html_entities(desc_raw);
                            let desc_clean = RE_ALL_TAGS.replace_all(&desc_decoded, " ");
                            let desc_final =
                                RE_WHITESPACE.replace_all(&desc_clean, " ").trim().to_string();

                            let snippet = if !date_raw.is_empty() {
                                format!("{} ({})", desc_final, date_raw)
                            } else {
                                desc_final
                            };

                            let truncated_snip = if snippet.chars().count() > 250 {
                                snippet.chars().take(250).collect::<String>() + "..."
                            } else {
                                snippet
                            };

                            results.push(SearchResultItem {
                                title: title_clean,
                                url: link_raw.to_string(),
                                snippet: truncated_snip,
                            });

                            if results.len() >= max_results {
                                break;
                            }
                        }
                    }
                }
            }

            if results.len() >= max_results {
                break;
            }
        }

        if results.len() >= max_results {
            break;
        }
    }

    results
}

fn search_osm_places(query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let s1 = RE_OSM_CLEAN_PREFIX.replace(query.trim(), "").to_string();
    let s2 = RE_OSM_ADJ.replace_all(&s1, "").to_string();
    let clean = RE_WHITESPACE.replace_all(&s2, " ").trim().to_string();

    if clean.is_empty() {
        return vec![];
    }

    let encoded = url::form_urlencoded::byte_serialize(clean.as_bytes()).collect::<String>();
    let url = format!(
        "https://nominatim.openstreetmap.org/search?q={}&format=json&limit={}",
        encoded, max_results
    );

    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("5")
        .arg("-A")
        .arg("MochiDesktopCompanion/1.0")
        .arg("--")
        .arg(&url)
        .output();

    let mut results = Vec::new();
    if let Ok(out) = output {
        if out.status.success() {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                if let Some(items) = val.as_array() {
                    for it in items {
                        let dname = it.get("display_name").and_then(|v| v.as_str()).unwrap_or("");
                        let name = it.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let t = it.get("type").and_then(|v| v.as_str()).unwrap_or("place");
                        let lat = it.get("lat").and_then(|v| v.as_str()).unwrap_or("");
                        let lon = it.get("lon").and_then(|v| v.as_str()).unwrap_or("");
                        let title = if !name.is_empty() {
                            format!("{} ({})", name, t)
                        } else {
                            format!("{} ({})", clean, t)
                        };
                        let map_url =
                            format!("https://www.openstreetmap.org/?mlat={}&mlon={}", lat, lon);
                        results.push(SearchResultItem {
                            title,
                            url: map_url,
                            snippet: format!("Venue / Location: {}", dname),
                        });
                        if results.len() >= max_results {
                            break;
                        }
                    }
                }
            }
        }
    }
    results
}

fn search_wikipedia_fulltext(query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let encoded = url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>();
    let url = format!(
        "https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch={}&utf8=&format=json&srlimit={}",
        encoded, max_results
    );

    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("6")
        .arg("-A")
        .arg("MochiDesktopCompanion/1.0")
        .arg("--")
        .arg(&url)
        .output();

    let mut results = Vec::new();

    if let Ok(out) = output {
        if out.status.success() {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                if let Some(hits) = val.pointer("/query/search").and_then(|v| v.as_array()) {
                    for hit in hits {
                        let t = hit.get("title").and_then(|v| v.as_str()).unwrap_or("");
                        let s_raw = hit.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
                        let s_dec = decode_html_entities(s_raw);
                        let s_clean = RE_ALL_TAGS.replace_all(&s_dec, "").trim().to_string();

                        if !t.is_empty() {
                            let slug = t.replace(' ', "_");
                            let wiki_url = format!(
                                "https://en.wikipedia.org/wiki/{}",
                                url::form_urlencoded::byte_serialize(slug.as_bytes())
                                    .collect::<String>()
                            );
                            results.push(SearchResultItem {
                                title: t.to_string(),
                                url: wiki_url,
                                snippet: s_clean,
                            });
                        }
                    }
                }
            }
        }
    }

    if results.is_empty() {
        return search_wikipedia(query, max_results);
    }

    results
}

fn check_weather(city: &str) -> Option<SearchResultItem> {
    let clean_city = city.trim();
    if clean_city.is_empty() {
        return None;
    }
    let encoded = url::form_urlencoded::byte_serialize(clean_city.as_bytes()).collect::<String>();
    let url = format!(
        "https://wttr.in/{}?format=%l:+%C+%t+(Humidity:+%h,+Wind:+%w)",
        encoded
    );
    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("5")
        .arg("--")
        .arg(&url)
        .output()
        .ok()?;
    if output.status.success() {
        let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !text.is_empty() && !text.contains("Unknown location") && !text.contains("<html>") {
            return Some(SearchResultItem {
                title: format!("Live Weather for {}", clean_city),
                url: format!("https://wttr.in/{}", encoded),
                snippet: text,
            });
        }
    }
    None
}

fn search_wikipedia(query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let encoded = url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>();
    let url = format!(
        "https://en.wikipedia.org/w/api.php?action=opensearch&search={}&limit={}&namespace=0&format=json",
        encoded, max_results
    );
    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-L")
        .arg("--proto")
        .arg("=http,https")
        .arg("--max-time")
        .arg("6")
        .arg("-A")
        .arg("MochiDesktopCompanion/1.0")
        .arg("--")
        .arg(&url)
        .output();

    let mut results = Vec::new();
    if let Ok(out) = output {
        if out.status.success() {
            if let Ok(json_val) = serde_json::from_slice::<serde_json::Value>(&out.stdout) {
                if let Some(arr) = json_val.as_array() {
                    let titles = arr.get(1).and_then(|v| v.as_array());
                    let snippets = arr.get(2).and_then(|v| v.as_array());
                    let links = arr.get(3).and_then(|v| v.as_array());
                    if let (Some(t_arr), Some(s_arr), Some(l_arr)) = (titles, snippets, links) {
                        for i in 0..t_arr.len() {
                            let t = t_arr.get(i).and_then(|v| v.as_str()).unwrap_or("");
                            let s = s_arr.get(i).and_then(|v| v.as_str()).unwrap_or("");
                            let l = l_arr.get(i).and_then(|v| v.as_str()).unwrap_or("");
                            if !t.is_empty() && !l.is_empty() {
                                results.push(SearchResultItem {
                                    title: t.to_string(),
                                    url: l.to_string(),
                                    snippet: s.to_string(),
                                });
                            }
                        }
                    }
                }
            }
        }
    }
    results
}

fn search_tavily(
    api_key: &str,
    query: &str,
    max_results: usize,
) -> Result<Vec<SearchResultItem>, String> {
    let clean_key: String = api_key.chars().filter(|c| !c.is_control()).collect();
    let payload = serde_json::json!({
        "query": query,
        "max_results": max_results,
        "search_depth": "basic",
        "include_answer": true
    });
    let payload_str = payload.to_string();

    let output = new_hidden_command("curl")
        .arg("-s")
        .arg("-X")
        .arg("POST")
        .arg("--proto")
        .arg("=http,https")
        .arg("-H")
        .arg("Content-Type: application/json")
        .arg("-H")
        .arg(format!("Authorization: Bearer {}", clean_key.trim()))
        .arg("-d")
        .arg(&payload_str)
        .arg("--")
        .arg("https://api.tavily.com/search")
        .output()
        .map_err(|e| e.to_string())?;

    if !output.status.success() {
        return Err("Tavily request failed".to_string());
    }
    let val: serde_json::Value =
        serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())?;
    let mut results = Vec::new();
    if let Some(items) = val.get("results").and_then(|r| r.as_array()) {
        for it in items {
            let t = it.get("title").and_then(|v| v.as_str()).unwrap_or("");
            let u = it.get("url").and_then(|v| v.as_str()).unwrap_or("");
            let s = it.get("content").and_then(|v| v.as_str()).unwrap_or("");
            results.push(SearchResultItem {
                title: t.to_string(),
                url: u.to_string(),
                snippet: s.to_string(),
            });
        }
    }
    Ok(results)
}

fn perform_web_search_sync(
    query: String,
    max_results: Option<usize>,
    engine: Option<String>,
    api_key: Option<String>,
) -> Result<SearchResponse, String> {
    let limit = max_results.unwrap_or(5);
    let q_clean = query.trim();
    if q_clean.is_empty() {
        return Ok(SearchResponse {
            query: query.clone(),
            results: vec![],
            source: "none".to_string(),
        });
    }

    let q_lower = q_clean.to_lowercase();
    if q_lower.starts_with("weather in ")
        || q_lower.starts_with("weather ")
        || q_lower.starts_with("cuaca di ")
        || q_lower.starts_with("cuaca ")
    {
        let city = q_clean
            .trim_start_matches("weather in ")
            .trim_start_matches("weather ")
            .trim_start_matches("cuaca di ")
            .trim_start_matches("cuaca ")
            .trim();
        if let Some(w_item) = check_weather(city) {
            return Ok(SearchResponse {
                query: query.clone(),
                results: vec![w_item],
                source: "weather".to_string(),
            });
        }
    }

    if let Some(key) = api_key {
        if !key.trim().is_empty() {
            if let Ok(t_results) = search_tavily(&key, q_clean, limit) {
                if !t_results.is_empty() {
                    return Ok(SearchResponse {
                        query: query.clone(),
                        results: t_results,
                        source: "tavily".to_string(),
                    });
                }
            }
        }
    }

    if engine.as_deref() == Some("wikipedia") {
        let wiki_items = search_wikipedia_fulltext(q_clean, limit);
        return Ok(SearchResponse {
            query: query.clone(),
            results: wiki_items,
            source: "wikipedia".to_string(),
        });
    }

    if engine.as_deref() == Some("google_news") || engine.as_deref() == Some("news") {
        let news_items = search_google_news(q_clean, limit);
        return Ok(SearchResponse {
            query: query.clone(),
            results: news_items,
            source: "google_news".to_string(),
        });
    }

    if engine.as_deref() == Some("bing") {
        if let Ok(b_results) = search_bing_html(q_clean, limit) {
            if !b_results.is_empty() {
                return Ok(SearchResponse {
                    query: query.clone(),
                    results: b_results,
                    source: "bing".to_string(),
                });
            }
        }
    }

    let is_news_query = [
        "latest", "news", "released", "release", "launch", "launched", "today", "yesterday",
        "update", "berita", "terbaru", "rilis", "mobil", "car", "honda", "toyota", "presiden",
        "politik", "harga", "market", "sport", "score", "game", "match",
    ]
    .iter()
    .any(|&k| q_lower.contains(k));

    if is_news_query {
        let news = search_google_news(q_clean, limit);
        if !news.is_empty() {
            return Ok(SearchResponse {
                query: query.clone(),
                results: news,
                source: "google_news".to_string(),
            });
        }
    }

    let is_places_query = [
        "restaurant", "resto", "makan", "cafe", "kafe", "food", "hotel", "wisata", "kuliner",
        "dining", "place", "tempat", "bogor", "jakarta", "bandung", "bali",
    ]
    .iter()
    .any(|&k| q_lower.contains(k));

    if is_places_query {
        let news_places = search_google_news(q_clean, limit);
        let osm_places = search_osm_places(q_clean, limit);
        let mut combined = news_places;
        for p in osm_places {
            if combined.len() < limit {
                combined.push(p);
            }
        }
        if !combined.is_empty() {
            return Ok(SearchResponse {
                query: query.clone(),
                results: combined,
                source: "places_and_news".to_string(),
            });
        }
    }

    let g_news = search_google_news(q_clean, limit);
    if !g_news.is_empty() {
        return Ok(SearchResponse {
            query: query.clone(),
            results: g_news,
            source: "google_news".to_string(),
        });
    }

    if let Ok(bing_results) = search_bing_html(q_clean, limit) {
        if !bing_results.is_empty() {
            return Ok(SearchResponse {
                query: query.clone(),
                results: bing_results,
                source: "bing".to_string(),
            });
        }
    }

    let wiki_items = search_wikipedia_fulltext(q_clean, limit);
    if !wiki_items.is_empty() {
        return Ok(SearchResponse {
            query: query.clone(),
            results: wiki_items,
            source: "wikipedia".to_string(),
        });
    }

    let wiki_basic = search_wikipedia(q_clean, limit);
    Ok(SearchResponse {
        query: query.clone(),
        results: wiki_basic,
        source: "wikipedia_fallback".to_string(),
    })
}

#[tauri::command]
pub async fn web_search(
    query: String,
    max_results: Option<usize>,
    engine: Option<String>,
    api_key: Option<String>,
) -> Result<SearchResponse, String> {
    tokio::task::spawn_blocking(move || perform_web_search_sync(query, max_results, engine, api_key))
        .await
        .map_err(|e| format!("Execution error: {}", e))?
}

#[tauri::command]
pub async fn web_fetch(url: String, max_chars: Option<usize>) -> Result<WebFetchResult, String> {
    let limit = max_chars.unwrap_or(3500);

    let parsed = url::Url::parse(&url).map_err(|e| format!("Invalid URL: {}", e))?;
    let scheme = parsed.scheme().to_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("Only http and https protocols are permitted".to_string());
    }

    if let Some(host) = parsed.host_str() {
        let h_lower = host.to_lowercase();
        if h_lower == "localhost"
            || h_lower == "127.0.0.1"
            || h_lower == "::1"
            || h_lower.starts_with("127.")
        {
            return Err("Requests to local host addresses are not allowed in web fetch".to_string());
        }
    } else {
        return Err("URL must specify a valid host".to_string());
    }

    let url_str = parsed.to_string();

    tokio::task::spawn_blocking(move || {
        let output = new_hidden_command("curl")
            .arg("-s")
            .arg("-L")
            .arg("--proto")
            .arg("=http,https")
            .arg("--max-time")
            .arg("15")
            .arg("-A")
            .arg("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
            .arg("--")
            .arg(&url_str)
            .output()
            .map_err(|e| format!("Failed to fetch URL: {}", e))?;

        let status = if output.status.success() { 200 } else { 500 };
        let body = String::from_utf8_lossy(&output.stdout).to_string();
        if body.trim().is_empty() {
            return Err("Web page returned empty response".to_string());
        }

        let (title, content) = html_to_clean_text(&body, limit);
        let clean_title = if title.is_empty() {
            url_str.clone()
        } else {
            title
        };
        let len = content.chars().count();

        Ok(WebFetchResult {
            url: url_str,
            title: clean_title,
            content,
            length: len,
            status,
        })
    })
    .await
    .map_err(|e| format!("Execution error: {}", e))?
}
