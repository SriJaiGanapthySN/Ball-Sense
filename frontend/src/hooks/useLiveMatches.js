import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentScores, getLiveMatches } from "../api.js";
import { mergeMatchUpdate } from "../lib/liveMatches.js";

let cachedFeed = null;
let pendingRequest = null;

function loadFeed() {
  const cacheAge = Date.now() - Date.parse(cachedFeed?.fetched_at || "");
  if (cachedFeed && cacheAge < (cachedFeed.refresh_after_seconds || 60) * 1000) {
    return Promise.resolve(cachedFeed);
  }
  if (!pendingRequest) {
    pendingRequest = getLiveMatches().then((feed) => {
      cachedFeed = feed;
      return feed;
    }).finally(() => { pendingRequest = null; });
  }
  return pendingRequest;
}

export default function useLiveMatches(active) {
  const [feed, setFeed] = useState(cachedFeed);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);
  const [now, setNow] = useState(Date.now());
  const latestDetail = useRef(null);
  const updateMatch = useCallback(({ match, fetched_at }) => {
    const update = { match, fetched_at };
    latestDetail.current = update;
    setFeed((current) => mergeMatchUpdate(current, update));
  }, []);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let busy = false;
    async function refresh() {
      if (document.hidden || busy) return;
      busy = true;
      setLoading(true);
      try {
        const result = await loadFeed();
        if (!disposed) {
          setFeed(mergeMatchUpdate(result, latestDetail.current));
          setError(null);
          setNow(Date.now());
        }
      } catch (failure) {
        if (!disposed) setError(failure);
      } finally {
        busy = false;
        if (!disposed) setLoading(false);
      }
    }
    refresh();
    return () => {
      disposed = true;
    };
  }, [active, refreshToken]);

  const hasFeed = Boolean(feed);
  // Only request the small current panel when the first full schedule is slow.
  useEffect(() => {
    if (!active || hasFeed || !loading) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      getCurrentScores(controller.signal).then((panel) => {
        if (!controller.signal.aborted && panel.matches.length) setFeed((current) => current ?? panel);
      }).catch((failure) => { if (!controller.signal.aborted) setError(failure); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [active, hasFeed, loading]);

  const refreshSeconds = feed?.current_only && loading ? 60 : feed?.refresh_after_seconds || 60;
  useEffect(() => {
    if (!active) return;
    const requestRefresh = () => {
      if (!document.hidden) setRefreshToken((value) => value + 1);
    };
    const interval = autoRefresh ? window.setInterval(requestRefresh, refreshSeconds * 1000) : null;
    const visibilityHandler = () => {
      if (autoRefresh || (!hasFeed && !error)) requestRefresh();
    };
    document.addEventListener("visibilitychange", visibilityHandler);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", visibilityHandler);
    };
  }, [active, autoRefresh, hasFeed, refreshSeconds, error]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [active]);

  const isStale = !!feed && now - Date.parse(feed.fetched_at) >= refreshSeconds * 2000;
  return { feed, loading, error, autoRefresh, setAutoRefresh, isStale, updateMatch, refresh: () => setRefreshToken((value) => value + 1) };
}