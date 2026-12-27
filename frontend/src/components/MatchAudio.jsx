import { useEffect, useRef, useState } from 'react';
import { Music, SkipBack, SkipForward, Volume2 } from 'lucide-react';
import songs from '../lib/songs.json';

function tone(context, output, frequency, start, duration, type = 'sine') {
  const voice = context.createOscillator();
  const envelope = context.createGain();
  voice.type = type;
  voice.frequency.value = frequency;
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(0.24, start + 0.012);
  envelope.gain.exponentialRampToValueAtTime(0.001, start + duration);
  voice.connect(envelope).connect(output);
  voice.start(start);
  voice.stop(start + duration);
}

export function BackgroundMusic() {
  const [track, setTrack] = useState(0);
  const [local, setLocal] = useState('');
  const player = useRef(null);
  const resume = useRef(false);
  const song = songs[track];
  useEffect(() => () => { if (local) URL.revokeObjectURL(local); }, [local]);
  useEffect(() => {
    if (resume.current && song) player.current.play().catch(() => {});
    resume.current = false;
  }, [song]);
  function choose(index) {
    resume.current = player.current && (!player.current.paused || player.current.ended);
    setLocal('');
    setTrack(index);
  }
  function skip(direction) {
    choose((track + direction + songs.length) % songs.length);
  }
  return <details className="site-music"
    onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.open = false; }}>
    <summary className="square-button" aria-label="Music player" title="Music player"><Music size={17} /></summary>
    <div className="music-panel">
      <div className="music-tracks">
        <button className="square-button" aria-label="Previous song" title="Previous song" disabled={!song} onClick={() => skip(-1)}><SkipBack size={16} /></button>
        <select aria-label="Song" value={track} onChange={event => choose(Number(event.target.value))}>
          {songs.map(({ id, title, lang }, index) => <option key={id} value={index}>{title} / {lang === 'ta' ? 'Tamil' : 'English'}</option>)}
          <option value={-1}>From this device</option>
        </select>
        <button className="square-button" aria-label="Next song" title="Next song" disabled={!song} onClick={() => skip(1)}><SkipForward size={16} /></button>
      </div>
      {!song && <input type="file" aria-label="Choose audio file" accept="audio/*" onChange={event => {
          const file = event.target.files[0];
          if (file) setLocal(URL.createObjectURL(file));
        }} />}
      {(song || local) && <audio ref={player} controls preload="none" loop={!song} onEnded={() => skip(1)}
        src={song ? `/music/${song.id}.mp3` : local} />}
      {song && <details><summary>Lyrics</summary><p lang={song.lang}>{song.lyrics.join('\n')}</p></details>}
    </div>
  </details>;
}

function gavel(context) {
  const start = context.currentTime;
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.065), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) {
    samples[index] = (Math.random() - 0.5) * Math.exp(-index * 120 / context.sampleRate);
  }
  const knock = context.createBufferSource();
  knock.buffer = buffer;
  knock.connect(context.destination);
  knock.start(start);
  tone(context, context.destination, 183, start, 0.24, 'triangle');
  tone(context, context.destination, 472, start, 0.095);
  tone(context, context.destination, 132, start + 0.085, 0.14, 'triangle');
}

function announce(words, onSale) {
  const speech = window.speechSynthesis;
  if (!speech) { onSale?.(); return; }
  const call = new SpeechSynthesisUtterance(words);
  const voices = speech.getVoices();
  const voice = ['en-IN', 'en-GB', 'en-US'].map(lang => voices.find(item => item.lang === lang)).find(Boolean);
  if (voice) call.voice = voice;
  call.lang = voice?.lang || 'en-IN';
  call.rate = onSale ? 1.12 : 1.04;
  call.pitch = onSale ? 0.94 : 1;
  if (onSale) {
    const saleIndex = Math.max(0, words.indexOf('Sold!'));
    call.onboundary = event => { if (event.charIndex >= saleIndex) onSale(); };
    call.onend = onSale;
  }
  speech.speak(call);
}

function saleCall(context, team, price, heard) {
  const calls = team ? ['Going once!', 'Going twice!'].slice(heard) : [];
  const result = team ? `Sold! To ${team.split('').join(' ')}, for ${price} crore!` : 'No bids. Unsold.';
  let timer = window.setTimeout(strike, calls.length * 850);
  function strike() {
    if (timer === null) return;
    window.clearTimeout(timer);
    timer = null;
    if (context.state !== 'closed') gavel(context);
  }
  announce([...calls, result].join(' '), strike);
}

export function AuctionAudio({ turn, name, stage, team, price, left }) {
  const [enabled, setEnabled] = useState(false);
  const audio = useRef(null);
  const previous = useRef({});
  function startAudio() {
    audio.current ??= new AudioContext();
    audio.current.resume();
    return audio.current;
  }
  useEffect(() => () => {
    if (audio.current) { audio.current.close(); window.speechSynthesis?.cancel(); }
  }, []);
  useEffect(() => {
    if (!enabled || !name) return;
    const prior = previous.current;
    const sold = stage === 'sold';
    const count = stage === 'open' && team && left <= 6 ? (left <= 3 ? 2 : 1) : 0;
    const same = prior.turn === turn && prior.name === name;
    if (same && prior.stage === stage && prior.price === price && prior.count === count) return;
    const heard = same && prior.price === price ? prior.count : 0;
    previous.current = { turn, name, stage, price, count: stage === 'rtm' ? heard : count };
    const context = audio.current;
    const start = context.currentTime;
    const speech = window.speechSynthesis;
    if (!same && prior.stage !== 'sold') speech?.cancel();
    if (same && prior.price !== price && prior.stage === 'open' && prior.price > 0) speech?.cancel();
    if (sold) {
      saleCall(context, team, price, heard);
    } else if (!same) announce(`Up next, ${name}.`);
    else if (stage === 'rtm') announce('Right to match?');
    else if (count > heard) announce(['Going once!', 'Going twice!'].slice(heard, count).join(' '));
    else if (team && price !== prior.price) {
      tone(context, context.destination, 660, start, 0.11);
      if (!speech?.speaking) announce(`${price} crore, ${team.split('').join(' ')}.`);
    }
  }, [enabled, turn, name, stage, team, price, left]);
  if (!window.AudioContext) return null;
  return <div className="auction-audio"><label className="switch-label"><input type="checkbox" checked={enabled} onChange={event => {
    if (event.target.checked) {
      startAudio();
      window.speechSynthesis?.cancel();
    } else {
      window.speechSynthesis?.cancel();
      audio.current.close();
      audio.current = null;
      previous.current = {};
    }
    setEnabled(event.target.checked);
  }} />{window.speechSynthesis ? 'Auctioneer & sounds' : 'Auction sounds'}</label>
    {!name && <button type="button" className="square-button" aria-label="Preview auctioneer" title="Preview auctioneer" onClick={() => {
      window.speechSynthesis?.cancel();
      saleCall(startAudio(), 'CSK', 12, 0);
    }}><Volume2 size={16} /></button>}
  </div>;
}