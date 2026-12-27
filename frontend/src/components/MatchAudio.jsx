import { useEffect, useRef, useState } from 'react';
import { Music, Pause } from 'lucide-react';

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
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(22);
  const audio = useRef(null);
  useEffect(() => () => { audio.current?.context.close(); }, []);
  if (!window.AudioContext) return null;
  function toggle() {
    if (!audio.current) {
      const context = new AudioContext();
      const gain = context.createGain();
      gain.gain.value = volume / 100;
      gain.connect(context.destination);
      const loop = context.createBuffer(1, context.sampleRate * 16, context.sampleRate);
      const samples = loop.getChannelData(0);
      const notes = [0, 7, 12, 16, 14, 12, 7, 4, 0, 7, 14, 16, 19, 16, 14, 7];
      [110, 82.41, 98, 73.42].forEach((root, bar) => {
        for (let index = 0; index < 4 * context.sampleRate; index++) {
          const time = index / context.sampleRate;
          const beat = time % 0.5;
          const note = notes[(bar * 8 + Math.floor(time * 2)) % notes.length];
          const melody = Math.sin(2 * Math.PI * root * 2 ** (1 + note / 12) * beat);
          const bass = Math.sin(2 * Math.PI * root * beat);
          samples[bar * context.sampleRate * 4 + index] = Math.sin(Math.PI * beat * 2) * (0.18 * melody + 0.24 * bass);
        }
      });
      const source = context.createBufferSource();
      source.buffer = loop;
      source.loop = true;
      source.connect(gain);
      source.start();
      audio.current = { context, gain };
    }
    const { context } = audio.current;
    if (playing) context.suspend(); else context.resume();
    setPlaying(!playing);
  }
  const label = playing ? 'Pause music' : 'Play music';
  return <div className="site-music">
    {playing && <input type="range" aria-label="Music volume" min="0" max="100" value={volume} onChange={event => {
      const value = Number(event.target.value);
      audio.current.gain.gain.setTargetAtTime(value / 100, audio.current.context.currentTime, 0.03);
      setVolume(value);
    }} />}
    <button className="square-button" aria-label={label} title={label} aria-pressed={playing} onClick={toggle}>{playing ? <Pause size={17} /> : <Music size={17} />}</button>
  </div>;
}

export function AuctionAudio({ turn, name, stage, team, price, left }) {
  const [enabled, setEnabled] = useState(false);
  const audio = useRef(null);
  const previous = useRef({});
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
    let words = '';
    if (sold) {
      tone(context, context.destination, 125, start, 0.15, 'triangle');
      tone(context, context.destination, 84, start + 0.09, 0.18, 'triangle');
      const calls = ['Going once', 'Going twice'].slice(heard);
      words = team ? [...calls, `Sold to ${team.split('').join(' ')}, ${price} crore`].join('. ') : 'Unsold';
    } else if (!same) words = name;
    else if (count) words = ['Going once', 'Going twice'].slice(heard, count).join('. ');
    else if (team && price !== prior.price) tone(context, context.destination, 660, start, 0.11);
    if (speech && words) {
      if (prior.stage !== 'sold' && (!same || prior.price !== price)) speech.cancel();
      const call = new SpeechSynthesisUtterance(words);
      call.lang = 'en-IN';
      call.rate = sold ? 1.4 : 1.15;
      speech.speak(call);
    }
  }, [enabled, turn, name, stage, team, price, left]);
  if (!window.AudioContext) return null;
  return <label className="switch-label"><input type="checkbox" checked={enabled} onChange={event => {
    if (event.target.checked) {
      audio.current = new AudioContext();
      audio.current.resume();
    } else {
      window.speechSynthesis?.cancel();
      audio.current.close();
      audio.current = null;
      previous.current = {};
    }
    setEnabled(event.target.checked);
  }} />{window.speechSynthesis ? 'Auctioneer & sounds' : 'Auction sounds'}</label>;
}