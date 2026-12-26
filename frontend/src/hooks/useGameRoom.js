import { useEffect, useRef, useState } from "react";
import { apiUrl } from "../api.js";
import { mergeRoomState, readRoomResponse, readRoomSession, ROOM_SESSION_KEY, roomAction, roomProtocolError, roomSocketUrl } from "../lib/handMultiplayer.js";

export default function useGameRoom(game) {
  const storageKey = game === "auction" ? "ballsense-auction-room-v1" : ROOM_SESSION_KEY;
  const rooms = `/${game}/rooms`;
  const [session, setSession] = useState(() => {
    try { return readRoomSession(window.sessionStorage, storageKey); } catch { return null; }
  });
  const [room, setRoom] = useState(null);
  const [connection, setConnection] = useState("idle");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pickPending, setPickPending] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [retry, setRetry] = useState(0);
  const socketRef = useRef(null);
  const roomRef = useRef(null);
  const pickRef = useRef(false);
  const requestRef = useRef(null);
  const clockOffset = useRef(0);

  function remember(next) {
    try {
      if (next) window.sessionStorage.setItem(storageKey, JSON.stringify(next));
      else window.sessionStorage.removeItem(storageKey);
    } catch {
      setError("Browser storage is blocked. Your seat will not survive a refresh.");
    }
    setSession(next);
  }

  const timed = Boolean(session && (game === "hand" || room?.deadline));
  useEffect(() => {
    if (!timed) return;
    const interval = window.setInterval(() => setNow(Date.now() + clockOffset.current), 1000);
    return () => window.clearInterval(interval);
  }, [timed]);

  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    if (!session) return;
    let stopped = false;
    let socket;
    let reconnectTimer;
    let heartbeat;
    let attempts = 0;
    let disconnectedAt = Date.now();

    function connect() {
      if (stopped) return;
      setConnection(attempts ? "reconnecting" : "connecting");
      socket = new WebSocket(roomSocketUrl(window.location, session.code, undefined, game));
      socketRef.current = socket;
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: "AUTH", token: session.token }));
        heartbeat = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "PING" }));
        }, 10000);
      };
      socket.onmessage = (event) => {
        if (stopped) return;
        let message;
        try { message = JSON.parse(event.data); } catch {
          setError("The room server returned an invalid message.");
          return;
        }
        if (message.serverNow) {
          clockOffset.current = message.serverNow - Date.now();
          setNow(message.serverNow);
        }
        if (message.type === "STATE") {
          const protocolError = roomProtocolError(message, game);
          if (protocolError) {
            stopped = true;
            window.clearInterval(heartbeat);
            roomRef.current = null;
            setRoom(null);
            setConnection("expired");
            setError(protocolError);
            socket.close(1000, "Outdated multiplayer server");
            return;
          }
          const next = mergeRoomState(roomRef.current, message);
          if (game === "auction" && roomRef.current && next.turn !== roomRef.current.turn) setError("");
          roomRef.current = next;
          setRoom(next);
          setConnection("connected");
          attempts = 0;
          disconnectedAt = null;
          if (next.phase !== "playing" || next.locked.includes(next.seat)) {
            pickRef.current = false;
            setPickPending(false);
          }
        } else if (message.type === "ERROR") {
          setError(message.message || "The room could not process that action.");
          pickRef.current = false;
          setPickPending(false);
        }
      };
      socket.onclose = (event) => {
        window.clearInterval(heartbeat);
        if (stopped) return;
        pickRef.current = false;
        setPickPending(false);
        if ([4001, 4003, 4004, 1008].includes(event.code)) {
          setConnection("expired");
          setError(event.code === 4001 ? "This seat was opened in another tab." : event.code === 4004 ? "This room has expired. Create or join another room." : "Your room session could not be restored.");
          return;
        }
        setConnection("reconnecting");
        disconnectedAt ??= Date.now();
        if (Date.now() - disconnectedAt >= 60000) {
          setConnection("offline");
          setError("Connection lost. Check your network and reconnect.");
          return;
        }
        attempts += 1;
        reconnectTimer = window.setTimeout(connect, Math.min(4000, 500 * 2 ** Math.min(attempts, 3)) + Math.random() * 200);
      };
      socket.onerror = () => setConnection("reconnecting");
    }
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      window.clearInterval(heartbeat);
      socket?.close();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [session, retry, game]);

  async function enter(path, payload) {
    if (requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(apiUrl(path), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload), signal: controller.signal,
      });
      const data = await readRoomResponse(response);
      roomRef.current = null;
      setRoom(null);
      remember(data);
    } catch (failure) {
      if (timedOut) setError("The multiplayer server took too long to respond. Please try again.");
      else if (failure.name !== "AbortError") setError(failure instanceof TypeError ? "Cannot reach the multiplayer server. Check your connection." : failure.message);
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) requestRef.current = null;
      setBusy(false);
    }
  }

  function send(type, values = {}) {
    const socket = socketRef.current;
    const current = roomRef.current;
    if (socket?.readyState !== WebSocket.OPEN || !current || (type === "PICK" && pickRef.current)) return false;
    // A late animation acknowledgement must never confirm the next innings for the player.
    if (["READY", "LINEUP", "PICK"].includes(type) && (!room || room.phase !== current.phase || room.turn !== current.turn || room.matchId !== current.matchId)) return false;
    if (type === "PICK") {
      pickRef.current = true;
      setPickPending(true);
    }
    setError("");
    // A click on an old price must carry the lot the owner saw, even if a new state just arrived.
    socket.send(JSON.stringify(roomAction(game === "auction" && type !== "LEAVE" ? room : current, type, values)));
    return true;
  }

  function leave() {
    send("LEAVE");
    requestRef.current?.abort();
    remember(null);
    roomRef.current = null;
    setRoom(null);
    setError("");
    setConnection("idle");
    pickRef.current = false;
    setPickPending(false);
  }

  return {
    room, session, connection, error, busy, pickPending, now, send, leave, clockOffset: clockOffset.current,
    create: (payload) => enter(rooms, payload),
    join: (code, payload) => enter(`${rooms}/${encodeURIComponent(code.trim().toUpperCase())}/join`, payload),
    reconnect: () => { setError(""); setRetry((previous) => previous + 1); },
  };
}