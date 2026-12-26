import { CanvasTexture, SRGBColorSpace } from "three";
import seedrandom from "seedrandom";

// Paint once, in ground coordinates. Camera motion must not move the mowing lines or crease marks.
export function cricketSurfaces(anisotropy) {
  const random = seedrandom("nightfall-ground");
  function paint(width, height, draw) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext("2d"), width, height);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = Math.min(8, anisotropy);
    return texture;
  }

  const sky = paint(3072, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#060e1a");
    sky.addColorStop(0.32, "#14263f");
    sky.addColorStop(0.5, "#8696af");
    sky.addColorStop(1, "#1e3240");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (const [level, color] of [[233, "#495e77"], [260, "#2d465b"], [282, "#172f36"]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) {
        const t = x / w * 2 * Math.PI;
        ctx.lineTo(x, level + 12 * Math.sin(t * 8 + level) + 6 * Math.cos(t * 21) + 2.5 * Math.sin(t * 49));
      }
      ctx.lineTo(w, h);
      ctx.fill();
    }
    ctx.fillStyle = "#ffda99";
    for (let i = 0; i < 180; i++) ctx.fillRect(random() * w, 265 + random() * 35, 1.5, 1);
  });

  const turf = paint(1024, 1024, (ctx, w, h) => {
    const light = ctx.createRadialGradient(w / 2, h / 2, 80, w / 2, h / 2, w / 2);
    light.addColorStop(0, "#81b34b");
    light.addColorStop(0.68, "#5a9c3f");
    light.addColorStop(1, "#2a6d35");
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 128) {
      ctx.fillStyle = "#163d2050";
      ctx.fillRect(x + 32, 0, 64, h);
      ctx.fillStyle = "#e2fc961c";
      ctx.fillRect(0, x + 32, w, 64);
    }
    const pixels = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const grain = (random.quick() - 0.5) * 24;
      for (let channel = 0; channel < 3; channel++) pixels.data[i + channel] += grain;
    }
    ctx.putImageData(pixels, 0, 0);
  });

  const pitch = paint(384, 2048, (ctx, w, h) => {
    const strip = ctx.createLinearGradient(0, 0, w, 0);
    strip.addColorStop(0, "#ac9b65");
    strip.addColorStop(0.11, "#d8bd87");
    strip.addColorStop(0.56, "#e4ca97");
    strip.addColorStop(0.9, "#d8bc84");
    strip.addColorStop(1, "#ab9964");
    ctx.fillStyle = strip;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 16000; i++) {
      ctx.fillStyle = i % 2 ? "#76512e2a" : "#fff7dc48";
      ctx.fillRect(random() * w, random() * h, 1 + random() * 2, 1 + random() * 6);
    }
    for (const end of [245, h - 245]) {
      for (let i = 0; i < 850; i++) {
        const x = w / 2 + (random() - random()) * 140;
        const y = end + (random() - random()) * 180;
        ctx.fillStyle = "#65422016";
        ctx.fillRect(x, y, random() * 7, random() * 16);
      }
      ctx.strokeStyle = "#66452359";
      for (let i = 0; i < 35; i++) {
        let x = random() * w;
        let y = end + (random() - 0.5) * 500;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let j = 0; j < 6; j++) {
          x += (random() - 0.5) * 21;
          y += random() * 11;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  });

  const willow = paint(512, 1216, (ctx, w, h) => {
    const inlay = (color, path) => {
      ctx.fillStyle = color;
      ctx.fill(new Path2D(path));
    };
    for (const back of [false, true]) {
      ctx.save();
      if (back) ctx.translate(w / 2, 0);
      const wood = ctx.createLinearGradient(0, 0, 256, 0);
      wood.addColorStop(0, "#c39760");
      wood.addColorStop(0.08, "#efd2a0");
      wood.addColorStop(0.56, "#fae4b9");
      wood.addColorStop(0.94, "#f2d5a6");
      wood.addColorStop(1, "#c39760");
      ctx.fillStyle = wood;
      ctx.fillRect(0, 0, 256, h);
      for (let x = 8; x < 251; x += 17 + random() * 13) {
        const drift = random() * 9 - 4;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.quadraticCurveTo(x + drift, h / 2, x + drift * 1.5, h);
        ctx.strokeStyle = "#b6834530";
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = "#98653268";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      inlay("#c89151", "M89 0 H167 L128 273 Z");
      inlay("#ebc38a", "M93 0 H163 L128 246 Z");
      if (back) {
        inlay("#102844", "M18 124 L117 175 V485 L18 300 Z M238 124 L139 175 V485 L238 300 Z");
        inlay("#15c9c4", "M18 163 L117 218 V274 L18 203 Z M238 163 L139 218 V274 L238 203 Z");
        inlay("#ffc14d", "M18 247 L117 336 V362 L18 269 Z M238 247 L139 336 V362 L238 269 Z");
      } else {
        inlay("#102844", "M19 148 L237 108 V314 L19 423 Z");
        inlay("#15c9c4", "M19 354 L237 270 V315 L19 424 Z");
        inlay("#e99d29", "M19 440 L237 329 V347 L19 469 Z");
        ctx.fillStyle = "#f9fcff";
        ctx.font = "italic 900 175px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("B", 123, 300);
      }
      ctx.restore();
    }
    ctx.fillStyle = "#102844";
    ctx.fillRect(0, h - 25, w, 25);
    ctx.fillStyle = "#17c3c5";
    ctx.fillRect(0, h - 25, w, 6);
  });

  const grip = paint(128, 512, (ctx, w, h) => {
    ctx.fillStyle = "#102844";
    ctx.fillRect(0, 0, w, h);
    for (let y = 26; y < h - 34; y += 12) {
      ctx.strokeStyle = "#32567a";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y + 12);
      ctx.stroke();
    }
    ctx.fillStyle = "#15c9c4";
    ctx.fillRect(0, 13, w, 13);
    ctx.fillRect(0, h - 32, w, 15);
    ctx.fillStyle = "#ffc14d";
    ctx.fillRect(0, h - 46, w, 6);
  });

  const tracker = paint(96, 96, (ctx) => {
    for (const [width, color] of [[10, "#0b152bba"], [5, "#fffdeb"]]) {
      ctx.beginPath();
      ctx.arc(48, 48, 40, 0, Math.PI * 2);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  });
  return { sky, turf, pitch, willow, grip, tracker };
}
