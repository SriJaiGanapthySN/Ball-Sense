import { useEffect, useState } from "react";
import { Link2, Share2 } from "lucide-react";
import { gameShare } from "../lib/gameShare.js";
import "./GameShare.css";

export default function GameShare(props) {
  const subject = props.room ? "invite" : props.result == null ? "game" : "score";
  const share = gameShare(window.location, props);
  return <ShareButtons key={share.text} subject={subject} {...share} />;
}

export function ShareButtons({ url, text, subject }) {
  const [notice, setNotice] = useState("");
  const [manual, setManual] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function share(linkOnly) {
    setManual("");
    setNotice("");
    if (!linkOnly && navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
        // If the share sheet is blocked, the clipboard can still be available.
      }
    }
    const value = linkOnly ? url : text;
    try {
      await navigator.clipboard.writeText(value);
      setNotice(linkOnly ? "Link copied" : "Message and link copied");
    } catch {
      setManual(value);
    }
  }

  return (
    <div className="game-share">
      <button type="button" className="btn" onClick={() => share(false)}><Share2 size={16} />Share {subject}</button>
      <button type="button" className="btn btn-secondary" onClick={() => share(true)}>
        <Link2 size={16} />Copy {subject} link
      </button>
      {notice && <small role="status">{notice}</small>}
      {manual && <label role="alert">Clipboard unavailable. Select and copy below.
        <textarea readOnly rows={manual === url ? 2 : Math.min(12, text.split("\n").length + 1)} value={manual} onFocus={(event) => event.target.select()} />
      </label>}
    </div>
  );
}
