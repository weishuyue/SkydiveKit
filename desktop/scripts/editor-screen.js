// Compare locally the test document's line in the outgoing screen
// frame with an independent capture of the verified TextEdit window.
const assert = require("node:assert/strict");
const { screen, nativeImage } = require("electron");
const { setTimeout: wait } = require("node:timers/promises");

const cols = 12;
function sample(image, [ox, oy, w, h], [x, y, width, height]) {
  const size = image.getSize();
  const sx = size.width / w,
    sy = size.height / h;
  const rect = {
    x: Math.round((x - ox) * sx),
    y: Math.round((y - oy) * sy),
    width: Math.round(width * sx),
    height: Math.round(height * sy),
  };
  assert.ok(
    rect.x >= 0 &&
      rect.y >= 0 &&
      rect.x + rect.width <= size.width &&
      rect.y + rect.height <= size.height,
    "Test line outside captured display",
  );
  // Integrate each patch at source resolution. A Retina PNG and a
  // downscaled JPEG cannot be compared reliably at individual glyph edges.
  const pixels = image.crop(rect).toBitmap();
  assert.equal(pixels.length, rect.width * rect.height * 4);
  const values = new Float64Array(cols * 3),
    counts = new Uint32Array(cols);
  for (let j = 0; j < rect.height; j++)
    for (let i = 0; i < rect.width; i++) {
      const cell = Math.floor((i * cols) / rect.width);
      counts[cell]++;
      for (let k = 0; k < 3; k++)
        values[cell * 3 + k] += pixels[(j * rect.width + i) * 4 + k];
    }
  return values.map((v, i) => v / counts[Math.floor(i / 3)]);
}

function distance(a, b) {
  assert.equal(a.length, cols * 3);
  assert.equal(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

async function editorScreen(
  editor,
  text,
  display = screen.getPrimaryDisplay(),
) {
  const { x, y, width, height } = display.bounds;
  const [[left, top]] = await editor.verify(text, "line");
  const place = async (a, b) => {
    await editor.verify(text, "place", a, b);
    await wait(200);
  };
  async function captureLine(state) {
    await editor.verify(text, state);
    const [window, line] = await editor.verify(text, "line");
    const png = await editor.capture();
    await editor.verify(text, state);
    const [after, current] = await editor.verify(text, "line");
    // WindowServer may round the outer edge differently by one point.
    assert.ok(after.every((v, i) => Math.abs(v - window[i]) <= 1));
    assert.deepEqual(current, line);
    const reference = sample(nativeImage.createFromBuffer(png), window, line);
    return { line, reference };
  }
  let previous;
  const restore = () => place(left, top);
  try {
    await place(x + 230, y + 170);
    return {
      restore,
      async baseline() {
        previous = (await captureLine("unselected")).reference;
      },
      async check(url, selected) {
        const state = selected ? "selected" : "unselected";
        const { line, reference } = await captureLine(state);
        const actual = sample(
          nativeImage.createFromDataURL(url),
          [x, y, width, height],
          line,
        );
        const error = distance(actual, reference);
        console.log("TextEdit mean channel error", Math.round(error));
        assert.ok(error < 18, "TextEdit display differs from window");
        if (selected) {
          assert.ok(
            previous &&
              distance(previous, reference) > 10 &&
              error < distance(actual, previous),
            "TextEdit display lacks selection",
          );
        } else {
          for (const values of [reference, actual]) {
            const green = values.filter((_, i) => i % 3 === 1);
            assert.ok(
              Math.max(...green) - Math.min(...green) > 35,
              "Blank TextEdit line",
            );
          }
          previous = reference;
        }
      },
    };
  } catch (e) {
    await restore();
    throw e;
  }
}
module.exports = { editorScreen };
