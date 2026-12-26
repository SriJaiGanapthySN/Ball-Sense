import { CanvasTexture, SRGBColorSpace } from "three";
import seedrandom from "seedrandom";

// Paint once, in ground coordinates. Camera motion must not move the mowing lines or crease marks.
export function cricketSurfaces(anisotropy, venue) {
  const random = seedrandom(`nightfall-${venue}`);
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
    const mountains = venue === "dharamshala";
    const sunset = venue === "chennai" || venue === "ahmedabad";
    sky.addColorStop(0.32, mountains ? "#4777ae" : sunset ? "#613c63" : "#14263f");
    sky.addColorStop(0.5, mountains ? "#c0e3fc" : sunset ? "#ffa475" : "#8696af");
    sky.addColorStop(1, "#1e3240");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    if (mountains) {
      for (let x = -60; x <= w; x += 68) {
        const peak = 125 + random() * 74;
        const ridge = (fill, points) => {
          ctx.fillStyle = fill;
          ctx.beginPath();
          for (const [dx, dy] of points) ctx.lineTo(x + dx, peak + dy);
          ctx.fill();
        };
        ridge("#47617f", [[-130, 158], [-54, 61], [-37, 55], [0, 0], [55, 62], [63, 59], [151, 159]]);
        ridge("#cbe0ef", [[-60, 70], [-37, 55], [0, 0], [28, 33], [6, 22], [-13, 63], [-8, 30]]);
        ridge("#f2fbff", [[0, 0], [55, 62], [25, 41], [39, 65], [0, 18], [-16, 35]]);
      }
    }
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
    if (venue === "mumbai" || venue === "bengaluru") {
      for (let x = 0; x < w;) {
        const width = 10 + random() * 25;
        const top = 276 - random() ** 2 * (venue === "mumbai" ? 91 : 58);
        ctx.fillStyle = random() > 0.5 ? "#192c46" : "#203650";
        ctx.fillRect(x, top, width, 310 - top);
        ctx.fillRect(x + 4, top - 4, width / 2, 5);
        for (let y = top + 3; y < 294; y += 5) {
          for (let dx = 2; dx < width - 2; dx += 4) {
            if (random() < 0.6) continue;
            ctx.fillStyle = random() < 0.6 ? "#ffdda2" : "#8bc8f3";
            ctx.fillRect(x + dx, y, 2, 2);
          }
        }
        x += width + random() * 8;
      }
    } else if (venue === "kolkata") {
      ctx.strokeStyle = "#273049";
      ctx.lineWidth = 4;
      for (let x = 0; x < w; x += w / 4) {
        ctx.beginPath();
        for (let i = -10; i <= 10; i++) {
          const top = 244 - 50 * Math.exp(-((Math.abs(i) - 6) ** 2) / 6);
          ctx.lineTo(x + i * 23, top);
          ctx.lineTo(x + i * 23 + 11, 258);
          ctx.lineTo(x + i * 23 + 23, top);
        }
        ctx.stroke();
        ctx.fillStyle = "#ffce72";
        ctx.fillRect(x - 230, 258, 460, 3);
      }
    }
    ctx.fillStyle = "#ffda99";
    for (let i = 0; i < 180; i++) ctx.fillRect(random() * w, 265 + random() * 35, 1.5, 1);
  });

  const turf = paint(1024, 1024, (ctx, w, h) => {
    const light = ctx.createRadialGradient(w / 2, h / 2, 80, w / 2, h / 2, w / 2);
    light.addColorStop(0, venue === "dharamshala" ? "#74ba60" : "#81b34b");
    light.addColorStop(0.68, venue === "kolkata" ? "#419047" : "#5a9c3f");
    light.addColorStop(1, "#2a6d35");
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
    if (venue === "ahmedabad" || venue === "chennai") {
      ctx.lineWidth = 50;
      ctx.strokeStyle = "#163d202d";
      for (let r = 65; r <= w / 2; r += 100) {
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else for (let x = 0; x < w; x += 128) {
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
  const stage = paint(1024, 512, (ctx, w, h) => {
    const wash = ctx.createRadialGradient(512, 440, 16, 512, 440, 570);
    wash.addColorStop(0, "#2c6191");
    wash.addColorStop(0.65, "#12223b");
    wash.addColorStop(1, "#06101e");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#b6e8ff24";
    for (let x = 0; x < w; x += 8) for (let y = 0; y < h; y += 8) ctx.fillRect(x, y, 3, 3);
    for (const x of [70, 328, 696, 954]) {
      const beam = ctx.createLinearGradient(0, 485, 0, 100);
      beam.addColorStop(0, "#b7ecff99");
      beam.addColorStop(1, "#9ce1ff00");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(x, 490);
      ctx.lineTo(x * 0.65 + 90, 112);
      ctx.lineTo(x * 0.65 + 270, 112);
      ctx.fill();
    }
  });
  return { sky, turf, pitch, willow, grip, tracker, stage };
}
